import { toast } from "sonner";

/** The slice of the toast API `runWithToast` needs; tests inject a fake. */
export type ToastSink = {
  success(msg: string): void;
  error(msg: string): void;
};

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * An error's text for the UI: an Error's message, or the value itself, since
 * Tauri's `invoke` rejects with the command's error string, not an Error.
 */
export function errorText(err: unknown): string {
  return reasonOf(err) || "Unknown error";
}

/**
 * Runs an action and reports the outcome as a toast. Resolves to the action's
 * result, or `undefined` when it failed (the failure is shown, not rethrown).
 */
export async function runWithToast<T>(
  action: () => Promise<T>,
  messages: { success?: string; error: string },
  sink: ToastSink = toast,
): Promise<T | undefined> {
  try {
    const result = await action();
    if (messages.success) sink.success(messages.success);
    return result;
  } catch (err) {
    sink.error(`${messages.error}: ${reasonOf(err)}`);
    return undefined;
  }
}
