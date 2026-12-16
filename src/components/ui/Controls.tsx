import { Check, ChevronDown } from "@untitledui/icons";
import {
  Children,
  type InputHTMLAttributes,
  isValidElement,
  type ReactNode,
  type TextareaHTMLAttributes,
  useMemo,
} from "react";
import {
  Button as AriaButton,
  Select as AriaSelect,
  Switch as AriaSwitch,
  ListBox,
  ListBoxItem,
  Popover,
} from "react-aria-components";
import { InputBase, type InputBaseProps } from "@/components/base/input/input";
import { ToggleBase } from "@/components/base/toggle/toggle";
import { cn } from "@/lib/cn";
import { InfoTooltip } from "./Overlay";

export function FieldLabel({
  label,
  hint,
  tooltip,
  htmlFor,
}: {
  label: string;
  hint?: string;
  tooltip?: string;
  htmlFor?: string;
}) {
  const effectiveTooltip = tooltip ?? hint;
  return (
    <div className="mb-1.5 flex h-4.5 items-center gap-1.5">
      <label
        htmlFor={htmlFor}
        className="truncate text-xs font-medium text-secondary-foreground"
      >
        {label}
      </label>
      {effectiveTooltip && (
        <InfoTooltip title={label} description={effectiveTooltip} />
      )}
    </div>
  );
}

type ControlsInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "size"
> & {
  /** Renders the official Untitled UI `?` HelpCircle tooltip inside the right side of the input. */
  tooltip?: string;
  /** Optional leading icon component rendered inside the left side of the input. */
  icon?: InputBaseProps["icon"];
  /** Highlights the input border with error styling. */
  isInvalid?: boolean;
};

/**
 * FleetDeck Input backed by official MIT Untitled UI `InputBase`
 * (`src/components/base/input/input.tsx`) with built-in inside-input `?` tooltip
 * and password visibility toggle.
 */
export function Input({
  className,
  tooltip,
  icon,
  isInvalid,
  disabled,
  ...props
}: ControlsInputProps) {
  const isCompact = className?.includes("h-8");
  return (
    <InputBase
      {...props}
      size="sm"
      tooltip={tooltip}
      icon={icon}
      isInvalid={isInvalid}
      isDisabled={disabled}
      wrapperClassName={cn(isCompact ? "h-8" : "h-9")}
      inputClassName={cn(isCompact && "px-2 py-1 text-xs", className)}
    />
  );
}

export type SelectOption = {
  value: string;
  label: string;
  /** Optional concise label shown inside the closed trigger button while `label` appears in the open dropdown. */
  triggerLabel?: string;
  disabled?: boolean;
  /** Optional element drawn before the label, in the list and the trigger (e.g. a colour swatch). */
  leading?: ReactNode;
};

const EMPTY_SENTINEL = "__FLEETDECK_EMPTY__";

function flattenText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(flattenText).join("");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return flattenText(node.props.children);
  }
  return "";
}

function extractOptions(children: ReactNode): SelectOption[] {
  const out: SelectOption[] = [];
  Children.forEach(children, (child) => {
    if (!child) return;
    if (Array.isArray(child)) {
      out.push(...extractOptions(child));
      return;
    }
    if (
      isValidElement<{
        value?: string | number;
        disabled?: boolean;
        children?: ReactNode;
      }>(child)
    ) {
      if (child.type === "option") {
        const label = flattenText(child.props.children).trim();
        const value =
          child.props.value !== undefined ? String(child.props.value) : label;
        out.push({ value, label, disabled: child.props.disabled });
      } else if (child.props.children) {
        out.push(...extractOptions(child.props.children));
      }
    }
  });
  return out;
}

type SelectProps = {
  value?: string;
  options?: SelectOption[];
  children?: ReactNode;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
  onValueChange?: (value: string) => void;
  onChange?: (event: { target: { value: string } }) => void;
};

/**
 * Untitled UI React Aria Select component styled strictly with semantic Valeon tokens.
 * Replaces native `<select>` so WebKitGTK/macOS/Windows all render an identical themed dropdown.
 */
export function Select({
  value = "",
  options: explicitOptions,
  children,
  placeholder = "Select…",
  disabled,
  className,
  "aria-label": ariaLabel,
  onValueChange,
  onChange,
}: SelectProps) {
  const options = useMemo(
    () => explicitOptions ?? extractOptions(children),
    [explicitOptions, children],
  );

  const encodedKey = value === "" ? EMPTY_SENTINEL : value;
  const selectedOption = options.find((o) => o.value === value);

  const handleSelection = (key: string | number | null) => {
    if (key === null) return;
    const raw = String(key);
    const decoded = raw === EMPTY_SENTINEL ? "" : raw;
    onValueChange?.(decoded);
    onChange?.({ target: { value: decoded } });
  };

  return (
    <AriaSelect
      selectedKey={encodedKey}
      onSelectionChange={handleSelection}
      isDisabled={disabled}
      aria-label={ariaLabel ?? placeholder}
      className={cn("w-full", className)}
    >
      <AriaButton
        className={cn(
          "flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-input bg-background/70 px-3 text-left text-sm text-foreground shadow-2xs transition-colors hover:border-ring/60 focus:border-ring focus:bg-card focus:outline-none focus:ring-2 focus:ring-ring/25 data-[open]:border-ring data-[open]:ring-2 data-[open]:ring-ring/25 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60",
          className?.includes("h-8") && "h-8 text-xs",
          className?.includes("font-mono") && "font-mono",
        )}
      >
        <span
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2",
            !selectedOption && "text-muted-foreground",
          )}
        >
          {selectedOption?.leading}
          <span className="truncate">
            {selectedOption?.triggerLabel ??
              selectedOption?.label ??
              placeholder}
          </span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[open]:rotate-180" />
      </AriaButton>

      <Popover
        offset={6}
        className={({ isEntering, isExiting }) =>
          cn(
            "z-[70] min-w-[max(var(--trigger-width),15rem)] max-w-[24rem] origin-(--trigger-anchor-point) overflow-hidden rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl outline-none will-change-transform",
            isEntering &&
              "animate-[fd-popover-in_150ms_cubic-bezier(0.16,1,0.3,1)_both]",
            isExiting && "animate-[fd-popover-out_110ms_ease-in_both]",
          )
        }
      >
        <ListBox className="max-h-64 overflow-y-auto outline-none">
          {options.map((opt) => {
            const id = opt.value === "" ? EMPTY_SENTINEL : opt.value;
            return (
              <ListBoxItem
                key={id}
                id={id}
                textValue={opt.label}
                isDisabled={opt.disabled}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm text-popover-foreground outline-none transition-colors data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[focused]:bg-sidebar-accent data-[focused]:text-sidebar-accent-foreground data-[selected]:font-medium"
              >
                {({ isSelected }) => (
                  <>
                    <span className="flex min-w-0 items-center gap-2 leading-snug">
                      {opt.leading}
                      {opt.label}
                    </span>
                    {isSelected && (
                      <Check className="size-4 shrink-0 text-fg-brand-primary" />
                    )}
                  </>
                )}
              </ListBoxItem>
            );
          })}
        </ListBox>
      </Popover>
    </AriaSelect>
  );
}

export function Textarea({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "w-full rounded-lg border border-input bg-background/70 p-3 text-sm text-foreground shadow-2xs transition-colors placeholder:text-muted-foreground/75 focus:border-ring focus:bg-card focus:outline-none focus:ring-2 focus:ring-ring/25 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60",
        className,
      )}
      {...props}
    />
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <AriaSwitch
      isSelected={checked}
      onChange={onChange}
      isDisabled={disabled}
      className="group flex cursor-pointer items-start justify-between gap-3 outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50"
    >
      {({ isSelected, isDisabled, isFocusVisible, isHovered }) => (
        <>
          {(label || description) && (
            <div className="min-w-0">
              {label && (
                <div className="text-sm font-medium text-foreground">
                  {label}
                </div>
              )}
              {description && (
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {description}
                </div>
              )}
            </div>
          )}
          <ToggleBase
            size="sm"
            isSelected={isSelected}
            isDisabled={isDisabled}
            isFocusVisible={isFocusVisible}
            isHovered={isHovered}
            className="mt-0.5"
          />
        </>
      )}
    </AriaSwitch>
  );
}
