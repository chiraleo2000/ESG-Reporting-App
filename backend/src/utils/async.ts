/**
 * Run `task` over every item strictly one after another (in order), resolving once the last
 * one finishes. Use this instead of `await` inside a loop where each step depends on the
 * previous one having completed (e.g. statements on a single transaction client, or
 * duplicate-sensitive upserts), so parallelism with Promise.all would be unsafe.
 */
export function runSequentially<T>(
  items: readonly T[],
  task: (item: T, index: number) => Promise<void>
): Promise<void> {
  return items.reduce<Promise<void>>(
    (previous, item, index) => previous.then(() => task(item, index)),
    Promise.resolve()
  );
}
