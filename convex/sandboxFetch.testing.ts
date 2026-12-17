/**
 * Test helpers for driving convex-fleet's work against the Sandbox provider
 * in convex-test. The second dot in the file name keeps Convex from
 * deploying it; vitest skips it because `.testing.ts` doesn't match its
 * `*.test.*` pattern.
 */
import type { ResourceInfo } from "@sayedhfatimi/convex-fleet";
import type { convexTest } from "convex-test";
import { vi } from "vitest";
import { api } from "./_generated/api";

type Backend = ReturnType<typeof convexTest>;
type Info = ResourceInfo;

/**
 * Serves the sandbox provider's HTTP calls (made inside convex-fleet's
 * actions) through `t.fetch`, from a loop started in the test's own context:
 * `t.fetch` can't be called from within the component's action.
 */
export function routeFetchToSandbox(t: Backend): () => Promise<void> {
  type Job = {
    path: string;
    init?: RequestInit;
    resolve: (r: Response) => void;
    reject: (e: unknown) => void;
  };
  const queue: Job[] = [];
  let wake: (() => void) | null = null;
  let running = true;
  const serve = (async () => {
    while (running) {
      const job = queue.shift();
      if (!job) {
        await new Promise<void>((r) => {
          wake = r;
        });
        continue;
      }
      try {
        job.resolve(await t.fetch(job.path, job.init));
      } catch (e) {
        job.reject(e);
      }
    }
  })();
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
    );
    return new Promise<Response>((resolve, reject) => {
      queue.push({ path: url.pathname + url.search, init, resolve, reject });
      wake?.();
      wake = null;
    });
  });
  return async () => {
    running = false;
    wake?.();
    await serve;
  };
}

/** Runs convex-fleet's scheduled work until the row satisfies `done`. */
export async function runUntil(
  t: Backend,
  id: string,
  done: (r: Info | null) => boolean,
): Promise<Info | null> {
  for (let i = 0; i < 40; i++) {
    const info = await t.query(api.servers.getResource, {
      id,
    });
    if (done(info)) return info;
    vi.advanceTimersByTime(5_000);
    await t.finishInProgressScheduledFunctions();
  }
  return await t.query(api.servers.getResource, { id });
}
