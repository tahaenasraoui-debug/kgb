import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { RomSystem } from "@/lib/kgb/types";
import type { PortalScene, StageAct, StageCart } from "./scene";

const PER_PAGE = 8;

export type StageGame = {
  id: string;
  title: string;
  system: RomSystem;
  color: number;
  converted: boolean;
};

/**
 * Decorative 3D view of the conversion. The results below never wait for it, and every download it
 * offers also exists as a normal button, so it can disappear entirely when WebGL is unavailable.
 */
export function PortalStage({
  games,
  act,
  started,
  excited,
  hidden,
  caption,
  onDownload,
  children,
}: {
  games: StageGame[];
  act: StageAct;
  /** Files have been added, so the stage makes room for the results. */
  started: boolean;
  excited: boolean;
  hidden: boolean;
  caption: string;
  children?: ReactNode;
  onDownload: (id: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const buttonsRef = useRef(new Map<string, HTMLButtonElement>());
  const [scene, setScene] = useState<PortalScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [pickedPage, setPickedPage] = useState(0);
  const [pointedId, setPointedId] = useState<string | null>(null);

  const pages = Math.max(1, Math.ceil(games.length / PER_PAGE));
  const page = Math.min(pickedPage, pages - 1);
  const visible = games.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  const pointed = visible.find((game) => game.id === pointedId) ?? null;

  const carts = useMemo<StageCart[]>(
    () => games.map(({ id, system, color, converted }) => ({ id, system, color, converted })),
    [games],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;
    let cancelled = false;
    let created: PortalScene | null = null;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => created?.setReduced(motion.matches);
    const sizes = new ResizeObserver(() => created?.resize(host.clientWidth, host.clientHeight));
    const views = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));

    // Three.js is its own chunk, fetched only after the page itself is usable.
    const load = () =>
      import("./scene")
        .then((mod) => {
          if (cancelled) return;
          created = new mod.PortalScene(
            canvas,
            (id, box) => {
              const button = buttonsRef.current.get(id);
              if (!button) return;
              button.style.visibility = box ? "visible" : "hidden";
              if (!box) return;
              button.style.width = `${Math.max(44, box.w)}px`;
              button.style.height = `${Math.max(44, box.h)}px`;
              button.style.transform = `translate(${box.x}px, ${box.y}px) translate(-50%, -50%)`;
            },
            motion.matches,
          );
          created.resize(host.clientWidth, host.clientHeight);
          sizes.observe(host);
          views.observe(host);
          motion.addEventListener("change", onMotion);
          setScene(created);
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
    const canIdle = typeof window.requestIdleCallback === "function";
    const handle = canIdle
      ? window.requestIdleCallback(load, { timeout: 1200 })
      : window.setTimeout(load, 200);

    return () => {
      cancelled = true;
      if (canIdle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
      sizes.disconnect();
      views.disconnect();
      motion.removeEventListener("change", onMotion);
      created?.dispose();
      setScene(null);
    };
  }, []);

  useEffect(() => scene?.setPaused(hidden || !onScreen), [scene, hidden, onScreen]);
  // Before setItems: new games must arrive on the act that is already showing.
  useEffect(() => scene?.setAct(act), [scene, act]);
  useEffect(() => scene?.setItems(carts, page), [scene, carts, page]);
  useEffect(() => scene?.setExcited(excited), [scene, excited]);
  useEffect(() => scene?.setHover(pointed?.id ?? null), [scene, pointed]);

  const extension = (game: StageGame) => (act === "ds" ? "nds" : game.system);

  return (
    <div className={hidden ? "hidden" : ""}>
      <div
        ref={hostRef}
        className={
          "relative overflow-hidden " +
          (failed ? "hidden" : started ? "h-[27.5rem] md:h-80" : "h-80 md:h-[26rem]")
        }
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse") return;
          const box = event.currentTarget.getBoundingClientRect();
          scene?.setPointer(
            ((event.clientX - box.left) / box.width) * 2 - 1,
            1 - ((event.clientY - box.top) / box.height) * 2,
          );
        }}
        onPointerLeave={() => scene?.setPointer(0, 0)}
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={
            "absolute inset-0 size-full transition-opacity duration-500 " +
            (scene ? "opacity-100" : "opacity-0")
          }
        />
        {scene &&
          visible.map((game) => (
            <button
              key={game.id}
              ref={(node) => {
                if (node) buttonsRef.current.set(game.id, node);
                else buttonsRef.current.delete(game.id);
              }}
              type="button"
              className="absolute left-0 top-0 rounded-lg"
              style={{ visibility: "hidden" }}
              aria-label={`Download ${game.title} (.${extension(game)})`}
              onClick={() => onDownload(game.id)}
              onPointerEnter={() => setPointedId(game.id)}
              onPointerLeave={() => setPointedId((cur) => (cur === game.id ? null : cur))}
              onFocus={() => setPointedId(game.id)}
              onBlur={() => setPointedId((cur) => (cur === game.id ? null : cur))}
            />
          ))}
      </div>

      {started && (
        <div className="bg-page">
          <div className="mx-auto flex min-h-20 max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4 sm:px-8">
            <p className="min-w-0 flex-1 basis-72 font-medium">
              {pointed ? `Download ${pointed.title} (.${extension(pointed)})` : caption}
            </p>
            {pages > 1 && !failed && (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-tint disabled:opacity-40"
                  aria-label="Previous cartridges"
                  disabled={page === 0}
                  onClick={() => setPickedPage(page - 1)}
                >
                  <ChevronLeft className="size-5" aria-hidden="true" />
                </button>
                <span className="tabular-nums">
                  {page * PER_PAGE + 1}–{page * PER_PAGE + visible.length} of {games.length}
                </span>
                <button
                  type="button"
                  className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-tint disabled:opacity-40"
                  aria-label="Next cartridges"
                  disabled={page === pages - 1}
                  onClick={() => setPickedPage(page + 1)}
                >
                  <ChevronRight className="size-5" aria-hidden="true" />
                </button>
              </div>
            )}
            {children}
          </div>
        </div>
      )}
    </div>
  );
}
