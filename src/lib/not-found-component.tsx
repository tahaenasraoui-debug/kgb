import { Link } from "@tanstack/react-router";

export function AppNotFoundComponent() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-7xl flex-col items-start justify-center gap-4 px-5 sm:px-8">
      <h1 className="text-4xl font-bold tracking-tight">There’s no page here</h1>
      <p className="max-w-[60ch] text-soft">Check the address, or go back and add your files.</p>
      <Link to="/" className="btn btn-blue mt-2">
        Go to KGB
      </Link>
    </main>
  );
}
