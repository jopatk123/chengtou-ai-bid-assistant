export class TechnicalDraftBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TechnicalDraftBlockedError";
  }
}

export class TechnicalDraftCancelledError extends Error {
  constructor(message = "已取消自动制作。") {
    super(message);
    this.name = "TechnicalDraftCancelledError";
  }
}

export function throwIfAborted(signal: AbortSignal) {
  if (signal.aborted) throw new TechnicalDraftCancelledError();
}

export async function delay(ms: number, signal: AbortSignal) {
  throwIfAborted(signal);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new TechnicalDraftCancelledError());
    };
    signal.addEventListener("abort", onAbort);
  });
}

export function stop(message: string): never {
  throw new TechnicalDraftBlockedError(message);
}

export function rethrowDraftError(error: unknown, fallback: string): never {
  if (
    error instanceof TechnicalDraftBlockedError ||
    error instanceof TechnicalDraftCancelledError
  )
    throw error;
  const message = error instanceof Error ? error.message.trim() : "";
  throw new TechnicalDraftBlockedError(message || fallback);
}
