/** Вращающаяся стопка стеклянных плит с размытыми градиентными гранями. Чистый CSS, без картинок. */
const SLABS = [
  { a: "var(--ui-blob-2)", b: "var(--ui-blob-1)", delay: "0s" },
  { a: "var(--ui-blob-4)", b: "var(--ui-blob-3)", delay: "-1.4s" },
  { a: "var(--ui-blob-1)", b: "var(--ui-blob-2)", delay: "-2.8s" },
];

export function GlassCube() {
  return (
    <div className="cube-scene" aria-hidden="true">
      <div className="cube-stack">
        {SLABS.map((s, i) => (
          <div key={i} className="slab" style={{ ["--a" as string]: s.a, ["--b" as string]: s.b, ["--i" as string]: i, animationDelay: s.delay }}>
            {["front", "back", "left", "right", "top", "bottom"].map((f) => (
              <span key={f} className={`face ${f}`} style={{ animationDelay: s.delay }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
