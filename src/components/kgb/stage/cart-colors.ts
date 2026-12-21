/** Blank cartridge colours. Shared by the 3D stage and the batch list so the two can be matched up. */
export const CART_COLORS = [
  "#e2483d",
  "#f0a52c",
  "#f2d043",
  "#4db85c",
  "#27b3a7",
  "#3f86ea",
  "#8a63dc",
  "#e56aa6",
  "#8b97ab",
] as const;

/** Picks a random colour that differs from the one before it. */
export function randomCartColor(previous: number): number {
  const step = 1 + Math.floor(Math.random() * (CART_COLORS.length - 1));
  return (Math.max(0, previous) + step) % CART_COLORS.length;
}
