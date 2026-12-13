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
