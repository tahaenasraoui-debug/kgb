import type { ErrorComponentProps } from "@tanstack/react-router";

const FALLBACK_MESSAGE = "An unexpected error occurred. Try reloading the page.";

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return FALLBACK_MESSAGE;
}

export function AppErrorComponent({ error, reset }: ErrorComponentProps) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-7xl flex-col items-start justify-center gap-4 px-5 sm:px-8">
      <h1 className="text-4xl font-bold tracking-tight">KGB stopped working</h1>
      <p className="max-w-[60ch] break-words text-soft">{errorMessage(error)}</p>
      <button type="button" className="btn btn-blue mt-2" onClick={() => reset()}>
        Try again
      </button>
    </main>
  );
}
