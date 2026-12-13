import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { isTauriRuntime } from "./tauri";

export async function notifyDesktop(
  title: string,
  body: string,
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    let granted = await isPermissionGranted();
    if (!granted) {
      const result = await requestPermission();
      granted = result === "granted";
    }
    if (granted) {
      sendNotification({ title, body });
    }
  } catch (err) {
    // Headless environments have no notification daemon; log, don't throw.
    console.warn("Desktop notification failed", err);
  }
}
