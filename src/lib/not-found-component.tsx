import { Link } from "@tanstack/react-router";
import { Compass } from "lucide-react";

export function AppNotFoundComponent() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-field px-6 text-center text-ink">
      <span className="text-line" aria-hidden="true">
        <Compass className="size-10" strokeWidth={2} />
      </span>
      <h1 className="text-xl font-extrabold">Page not found</h1>
      <p className="max-w-md text-sm font-semibold text-muted">
        That route does not exist. Return to the KGB workbench to inspect a CIA, GBA, GB, GBC, or
        NDS file.
      </p>
      <Link to="/" className="btn btn-primary">
        Back to workbench
      </Link>
    </main>
  );
}
