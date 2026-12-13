import type { ButtonHTMLAttributes, ReactNode } from "react";
import {
  Button as UuiButton,
  type ButtonProps as UuiButtonProps,
} from "@/components/base/buttons/button";
import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "tertiary" | "destructive" | "ghost";
type Size = "xs" | "sm" | "md" | "lg";

const VARIANT_TO_UUI_COLOR: Record<
  Variant,
  NonNullable<UuiButtonProps["color"]>
> = {
  primary: "primary",
  secondary: "secondary",
  tertiary: "tertiary",
  destructive: "primary-destructive",
  ghost: "tertiary",
};

const SIZE_TO_UUI: Record<
  Size,
  { uui: NonNullable<UuiButtonProps["size"]>; extra: string }
> = {
  xs: { uui: "xs", extra: "px-2.5 py-1 text-xs" },
  sm: { uui: "xs", extra: "px-3 py-1.5 text-xs" },
  md: { uui: "sm", extra: "px-3.5 py-2 text-sm" },
  lg: { uui: "md", extra: "px-4 py-2.5 text-sm" },
};

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "color"> & {
  variant?: Variant;
  size?: Size;
  iconLeading?: ReactNode;
  iconTrailing?: ReactNode;
  isLoading?: boolean;
};

/**
 * FleetDeck Button backed directly by official MIT Untitled UI `Button`
 * (`src/components/base/buttons/button.tsx`) with skeuomorphic surfaces
 * and Valeon high-contrast primary-on-brand tokens.
 */
export function Button({
  variant = "secondary",
  size = "md",
  iconLeading,
  iconTrailing,
  isLoading,
  className,
  children,
  disabled,
  type = "button",
  onClick,
  "aria-label": ariaLabel,
  title,
  id,
  name,
  value,
  form,
}: ButtonProps) {
  const mappedSize = SIZE_TO_UUI[size];
  return (
    <UuiButton
      id={id}
      name={name}
      value={value !== undefined ? String(value) : undefined}
      form={form}
      type={type}
      aria-label={ariaLabel}
      color={VARIANT_TO_UUI_COLOR[variant]}
      size={mappedSize.uui}
      isDisabled={disabled}
      isLoading={isLoading}
      iconLeading={iconLeading}
      iconTrailing={iconTrailing}
      onClick={onClick as UuiButtonProps["onClick"]}
      className={cn(mappedSize.extra, className)}
      {...(title ? ({ title } as Record<string, string>) : {})}
    >
      {children}
    </UuiButton>
  );
}
