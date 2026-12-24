// Loading a view with a Retry: what's shown (spinner, error panel or the
// data) and how a load moves between them. Plain functions, so they're tested
// without a DOM (loadState.test.ts).

export interface LoadState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

export function initialLoad<T>(): LoadState<T> {
  return { data: null, error: null, loading: false };
}

// Data, once there is any, stays on screen; a failed reload shows above it.
export function view<T>(s: LoadState<T>): "spinner" | "error" | "ready" {
  if (s.data != null) return "ready";
  if (s.error != null && !s.loading) return "error";
  return "spinner";
}

// The message to show: an Error's text without the "Error: " prefix.
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// runLoad fetches and stores the data or the error. Retry is another call.
export async function runLoad<T>(fetcher: () => Promise<T>, set: (f: (s: LoadState<T>) => LoadState<T>) => void): Promise<void> {
  set((s) => ({ ...s, loading: true, error: null }));
  try {
    const data = await fetcher();
    set(() => ({ data, error: null, loading: false }));
  } catch (e) {
    const error = errorText(e);
    set((s) => ({ ...s, error, loading: false }));
  }
}
