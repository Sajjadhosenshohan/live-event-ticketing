import { memo } from "react";

export type Look = "free" | "selected" | "held" | "sold";

// State is shown by shape and symbol as well as colour: number, check, clock, cross
const style: Record<Look, { bg: string; fg: string; border: string; mark?: string; word: string }> = {
  free: { bg: "transparent", fg: "var(--mantine-color-text)", border: "var(--mantine-color-gray-6)", word: "available" },
  selected: { bg: "var(--mantine-color-indigo-7)", fg: "white", border: "var(--mantine-color-indigo-7)", mark: "✓", word: "selected" },
  held: { bg: "var(--mantine-color-yellow-1)", fg: "#5c3c00", border: "var(--mantine-color-yellow-8)", mark: "◷", word: "on hold" },
  sold: { bg: "var(--mantine-color-gray-3)", fg: "#333", border: "var(--mantine-color-gray-5)", mark: "✕", word: "sold" },
};

// A small non-interactive copy of a seat, for the legend
export const Swatch = ({ look }: { look: Look }) => {
  const s = style[look];
  return (
    <span aria-hidden style={{ display: "inline-grid", placeItems: "center", width: 20, height: 20, fontSize: 11, fontWeight: 600,
      borderRadius: "6px 6px 3px 3px", background: s.bg, color: s.fg, border: `2px ${look === "held" ? "dashed" : "solid"} ${s.border}` }}>
      {s.mark ?? 1}
    </span>
  );
};

function SeatButton({ label, number, look, price, onToggle }: { label: string; number: number; look: Look; price: string; onToggle: () => void }) {
  const s = style[look];
  const open = look === "free" || look === "selected";
  return (
    <button
      type="button"
      aria-label={`${label}, ${price}, ${s.word}`}
      aria-pressed={look === "selected"}
      aria-disabled={!open}
      onClick={() => open && onToggle()}
      style={{
        width: 30, height: 30, flex: "0 0 auto", borderRadius: "8px 8px 4px 4px", fontSize: 12, fontWeight: 600,
        background: s.bg, color: s.fg, border: `2px ${look === "held" ? "dashed" : "solid"} ${s.border}`,
        cursor: open ? "pointer" : "not-allowed", padding: 0,
      }}
    >
      {s.mark ?? number}
    </button>
  );
}

export default memo(SeatButton);
