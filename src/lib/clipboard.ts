import { toast } from "@/components/ui/Toast";
import type { ToastSink } from "@/lib/feedback";

export type ClipboardBackend = {
  write(text: string): Promise<void>;
  read(): Promise<string>;
};

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function createClipboard(backend: ClipboardBackend, sink: ToastSink) {
  return {
    /** Copies `text`, toasts the outcome, and resolves to whether it worked. */
    async copyText(text: string, what: string): Promise<boolean> {
      try {
        await backend.write(text);
        sink.success(`Copied ${what}`);
        return true;
      } catch (err) {
        sink.error(`Couldn't copy ${what}: ${reasonOf(err)}`);
        return false;
      }
    },
    /** Reads the clipboard; resolves to `null` (after a toast) on failure. */
    async readText(): Promise<string | null> {
      try {
        return await backend.read();
      } catch (err) {
        sink.error(`Couldn't paste: ${reasonOf(err)}`);
        return null;
      }
    },
  };
}

// Checked here rather than via `isTauriRuntime` from tauri.ts, which imports
// this module for its browser fallback (that would be a cycle).
function inTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const backend: ClipboardBackend = {
  async write(text) {
    if (inTauri()) {
      const { writeText } = await import(
        "@tauri-apps/plugin-clipboard-manager"
      );
      await writeText(text);
      return;
    }
    if (!navigator.clipboard) throw new Error("clipboard unavailable");
    await navigator.clipboard.writeText(text);
  },
  async read() {
    if (inTauri()) {
      const { readText } = await import("@tauri-apps/plugin-clipboard-manager");
      return await readText();
    }
    if (!navigator.clipboard) throw new Error("clipboard unavailable");
    return await navigator.clipboard.readText();
  },
};

const bound = createClipboard(backend, toast);
export const copyText = bound.copyText;
export const readText = bound.readText;
