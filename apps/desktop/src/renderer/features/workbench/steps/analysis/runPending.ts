// Check cancellation between items. The current item's transaction can finish normally.
export async function runPending<T>(
  items: readonly T[],
  signal: AbortSignal,
  run: (item: T, index: number) => Promise<void>,
) {
  let processed = 0;
  for (const item of items) {
    if (signal.aborted) break;
    await run(item, processed);
    processed++;
  }
  return processed;
}
