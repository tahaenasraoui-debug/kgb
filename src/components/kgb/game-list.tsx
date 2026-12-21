import { TriangleAlert, X } from "lucide-react";
import { formatBytes } from "@/lib/kgb/format";
import { gameTitle, heldRom, type Game } from "./games";
import { CART_COLORS } from "./stage/cart-colors";

function describe(game: Game): string {
  if (!game.loaded) return "Couldn’t be read";
  if (game.loaded.kind === "nds") return `NDS, ${formatBytes(game.loaded.info.fileSize)}`;
  const held = heldRom(game.loaded);
  return held ? `${held.system.toUpperCase()}, ${formatBytes(held.rom.length)}` : "";
}

export function GameList({
  games,
  activeId,
  onSelect,
  onRemove,
}: {
  games: Game[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <ul
      aria-label="Games"
      className="-mx-2 max-h-72 overflow-y-auto lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)]"
    >
      {games.map((game) => {
        const active = game.id === activeId;
        return (
          <li
            key={game.id}
            className={"flex items-center rounded-lg " + (active ? "bg-white" : "hover:bg-tint")}
          >
            <button
              type="button"
              onClick={() => onSelect(game.id)}
              aria-current={active}
              className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 text-left"
            >
              {game.loaded && game.loaded.kind !== "nds" ? (
                <span
                  aria-hidden="true"
                  className="h-5 w-7 shrink-0 rounded-[3px]"
                  style={{ backgroundColor: CART_COLORS[game.color] }}
                />
              ) : game.loaded ? (
                <span
                  aria-hidden="true"
                  className="mx-1 size-5 shrink-0 rounded-[3px] bg-graphite"
                />
              ) : (
                <TriangleAlert className="mx-1 size-5 shrink-0 text-red" aria-hidden="true" />
              )}
              <span className="min-w-0">
                <span className="block truncate font-semibold">{gameTitle(game)}</span>
                <span className="block truncate text-sm text-soft">{describe(game)}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onRemove(game.id)}
              aria-label={`Remove ${gameTitle(game)}`}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-soft hover:text-ink"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
