/** Живой фон хаба: медленные размытые пятна перетекают друг в друга. Цвета берутся из brand.json → ui.blobs. */
export function Aurora() {
  return (
    <div className="aurora" aria-hidden="true">
      <i className="blob b1" />
      <i className="blob b2" />
      <i className="blob b3" />
      <i className="blob b4" />
      <i className="grain-layer" />
    </div>
  );
}
