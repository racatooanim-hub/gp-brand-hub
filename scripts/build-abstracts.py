"""Набор абстрактных линий GamePush: вектор (SVG) -> PNG/WebP, одинаковая толщина линии и цвет бренда.

Запуск:  python scripts/build-abstracts.py            (SVG, PNG и файлы библиотеки)
         python scripts/build-abstracts.py --upload URL LOGIN PASSWORD   (ещё и загрузка в облачный хаб)

Все фигуры нарисованы в одних единицах (исходный лист 1024x576), рендерятся с одним масштабом K,
поэтому толщина линии у всех одинаковая. Мастер-цвет #1FDB01; другие цвета хаб получает перекраской по альфа-каналу при отрисовке.
"""
import json, math, os, sys, io, datetime
import fitz  # PyMuPDF
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SVG_DIR = os.path.join(ROOT, "brand", "abstract")
LIB_DIR = os.path.join(ROOT, "library", "assets")
W = 3.0          # толщина линии, ед.
R = 9.0          # радиус скруглений
K = 12           # пикселей на единицу
MASTER = "#1FDB01"   # мастер-цвет; в хабе цвет меняется при отрисовке (перекраска по альфа-каналу)


def f(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def rpoly(pts, r=R):
    """Ломаная со скруглёнными внутренними углами (дуги окружности)."""
    d = f"M{f(pts[0][0])} {f(pts[0][1])}"
    for i in range(1, len(pts) - 1):
        (x0, y0), (x1, y1), (x2, y2) = pts[i - 1], pts[i], pts[i + 1]
        l1, l2 = math.hypot(x1 - x0, y1 - y0), math.hypot(x2 - x1, y2 - y1)
        rr = min(r[i - 1] if isinstance(r, (list, tuple)) else r, l1 / 2, l2 / 2)
        ax, ay = x1 - (x1 - x0) / l1 * rr, y1 - (y1 - y0) / l1 * rr
        bx, by = x1 + (x2 - x1) / l2 * rr, y1 + (y2 - y1) / l2 * rr
        cross = (x1 - x0) * (y2 - y1) - (y1 - y0) * (x2 - x1)
        d += f" L{f(ax)} {f(ay)} A{f(rr)} {f(rr)} 0 0 {1 if cross > 0 else 0} {f(bx)} {f(by)}"
    d += f" L{f(pts[-1][0])} {f(pts[-1][1])}"
    return d


def sconn(x1, y1, x2, y2):
    """Плавный S-переход между двумя горизонталями."""
    xm = (x1 + x2) / 2
    return f"C{f(xm)} {f(y1)} {f(xm)} {f(y2)} {f(x2)} {f(y2)}"


# Каждая фигура: (id, русское имя, [элементы], (x0,y0,x1,y1), cap, join)
# элемент: ("p", d) линия; ("c", cx, cy, r) кольцо; ("d", cx, cy, r) точка
def shapes():
    S = []
    S.append(("steps-1", "Ступени", [("p", rpoly([(83, 68), (137, 68), (137, 117), (191, 117), (191, 166), (245, 166)]))], (83, 68, 245, 166), "round", "round"))
    A = [(317, 68), (391, 68), (391, 117), (438, 117), (438, 153), (479, 153)]
    B = [(317, 81), (378, 81), (378, 130), (425, 130), (425, 166), (479, 166)]
    S.append(("steps-2", "Ступени двойные", [("p", rpoly(A)), ("p", rpoly(B))], (317, 68, 479, 166), "round", "round"))
    S.append(("steps-ring", "Ступени с кольцом", [
        ("p", rpoly([(556, 119), (603, 119), (603, 158), (656, 158), (656, 83), (691.5, 83)])),
        ("c", 699, 83, 7), ("p", "M699 90.5 L699 121"), ("d", 699, 122, 4.2)], (556, 76, 706, 158), "round", "round"))
    S.append(("steps-dot", "Ступени с точкой", [
        ("p", rpoly([(790, 77), (840, 77), (840, 121), (890, 121), (890, 154), (932, 154)])), ("d", 936, 154, 4.2)], (790, 77, 941, 158), "round", "round"))
    S.append(("step-up", "Уступ", [("p", rpoly([(83, 304), (164, 304), (164, 271), (245, 271)]))], (83, 271, 245, 304), "round", "round"))
    fan = [
        f"M325 247 H358 {sconn(358, 247, 388, 268)} H404 {sconn(404, 268, 432, 288)}",
        f"M325 288 H340 {sconn(340, 288, 372, 268)} H404",
        f"M357 308 H390 {sconn(390, 308, 432, 288)}",
        f"M325 328 H348 {sconn(348, 328, 384, 308)} H390",
        "M395 288 H472",
    ]
    S.append(("fan", "Слияние линий", [("p", d) for d in fan], (325, 247, 472, 328), "round", "round"))
    S.append(("line-dots", "Линия с точками", [("p", "M557 288 H705"), ("d", 557, 288, 4.2), ("d", 705, 288, 4.2)], (557, 288, 705, 288), "round", "round"))
    S.append(("stairs", "Лестница", [("p", "M825 309 H851 V288 H878 V266 H905")], (825, 266, 905, 309), "butt", "miter"))
    S.append(("frame", "Рамка", [("p", f"M115 419 H213 A12 12 0 0 1 225 431 V495 A12 12 0 0 1 213 507 H115 A12 12 0 0 1 103 495 V431 A12 12 0 0 1 115 419 Z")], (103, 419, 225, 507), "round", "round"))
    S.append(("quarter", "Четверть круга", [("p", "M354 419 V507 H442 A88 88 0 0 0 354 419 Z")], (354, 419, 442, 507), "round", "miter"))
    S.append(("corner", "Угол двойной", [
        ("p", rpoly([(679, 414), (583, 414), (583, 512)], 16)), ("p", rpoly([(679, 435), (603, 435), (603, 512)], 12))], (583, 414, 679, 512), "butt", "round"))
    g = 8.5
    c = [(834, 441), (865, 463), (896, 485)]
    S.append(("metro", "Линия с узлами", [
        ("p", rpoly([(789, 418), (834, 418), (834, c[0][1] - g)])),
        ("p", rpoly([(834, c[0][1] + g), (834, 463), (c[1][0] - g, 463)])),
        ("p", rpoly([(c[1][0] + g, 463), (896, 463), (896, c[2][1] - g)])),
        ("p", rpoly([(896, c[2][1] + g), (896, 506), (942, 506)])),
        ("c", *c[0], 4.6), ("c", *c[1], 4.6), ("c", *c[2], 4.6)], (789, 418, 942, 506), "round", "round"))
    # ── Новые фигуры (одноцветные: «дырки» прозрачные, полутона через прозрачность) ──
    def circ(cx, cy, r):
        return f"M{f(cx - r)} {f(cy)} A{f(r)} {f(r)} 0 1 0 {f(cx + r)} {f(cy)} A{f(r)} {f(r)} 0 1 0 {f(cx - r)} {f(cy)} Z"

    def pill(x0, y0, x1, y1):
        h = y1 - y0
        r = h / 2
        return f"M{f(x0 + r)} {f(y0)} H{f(x1 - r)} A{f(r)} {f(r)} 0 0 1 {f(x1 - r)} {f(y1)} H{f(x0 + r)} A{f(r)} {f(r)} 0 0 1 {f(x0 + r)} {f(y0)} Z"

    S.append(("arch", "Арка", [("f", "M110 183 V117 A48 48 0 0 1 206 117 V183 Z " + circ(158, 105, 5), 1)], (110, 69, 206, 183), "round", "round"))
    S.append(("bite", "Квадрат с вырезом", [("f", "M331 79 H410 A48 48 0 0 0 458 127 V174 H331 Z " + circ(393, 141, 5), 1)], (331, 79, 458, 174), "round", "round"))
    S.append(("toggle-on", "Переключатель", [("f", pill(552, 97, 708, 155) + circ(578, 126, 16) + circ(578, 126, 13.5) + circ(578, 126, 9) + circ(578, 126, 4.5)
                                           + circ(680, 126, 15) + circ(680, 126, 9), 1)], (552, 97, 708, 155), "round", "round"))
    S.append(("toggle-off", "Переключатель светлый", [("f", pill(788, 98, 944, 155), 0.2), ("R", 816, 126.5, 15, 2.2, 0.55), ("d", 816, 126.5, 5, 1),
                                                    ("R", 916, 126.5, 12, 6, 1)], (788, 98, 944, 155), "round", "round"))
    A = [(80, 330), (168, 330), (168, 257), (236, 257)]
    B = [(80, 318), (156, 318), (156, 245), (236, 245)]
    S.append(("step-up-2", "Уступ двойной", [("p", rpoly(A, [24, 12])), ("p", rpoly(B, [12, 24]))], (80, 245, 236, 330), "round", "round"))
    S.append(("step-up-s", "Уступ плавный", [("p", rpoly([(316, 328), (395, 328), (395, 247), (472, 247)], 18))], (316, 247, 472, 328), "round", "round"))
    S.append(("stairs-up", "Лестница вверх", [("p", rpoly([(308, 343), (364, 343), (364, 289), (418, 289), (418, 233), (472, 233)], 14))], (308, 233, 472, 343), "round", "round"))
    S.append(("path-target", "Путь с мишенью", [("p", rpoly([(556, 283), (556, 247), (627, 247), (627, 328), (698, 328), (698, 296)], 10)),
                                                ("c", 698, 288, 8), ("d", 698, 288, 3.5)], (556, 247, 706, 328), "round", "round"))
    S.append(("path-node", "Путь с узлом", [("p", rpoly([(788, 257), (865, 257), (865, 311), (927, 311)], 12)), ("c", 935, 311, 7), ("d", 935, 311, 3)], (788, 257, 942, 318), "round", "round"))
    S.append(("squircle", "Скруглённый квадрат", [("f", "M124 393 H193 A22 22 0 0 1 215 415 V484 A22 22 0 0 1 193 506 H124 A22 22 0 0 1 102 484 V415 A22 22 0 0 1 124 393 Z", 1)], (102, 393, 215, 506), "round", "round"))
    S.append(("half-disc", "Полукруг", [("f", "M320 486 A73.5 73.5 0 0 1 467 486 Z " + circ(393.5, 452, 5) + " M329 450.8 H388 V453.2 H329 Z", 1)], (320, 413, 467, 486), "round", "round"))
    S.append(("tree", "Слияние узлами", [
        ("p", "M552 402 H588 A16 16 0 0 1 604 418 A16 16 0 0 1 588 434 H552"),
        ("p", "M552 466 H588 A16 16 0 0 1 604 482 A16 16 0 0 1 588 498 H552"),
        ("p", "M604 418 H639 A16 16 0 0 1 655 434 V466 A16 16 0 0 1 639 482 H604"),
        ("p", "M655 450 H708"), ("d", 604, 418, 4.5), ("d", 604, 482, 4.5), ("d", 655, 450, 4.5)], (552, 402, 708, 498), "round", "round"))
    S.append(("dots", "Точки и линия", [("d", 821, 425, 5), ("c", 890, 418, 8), ("d", 855, 448, 4.5), ("p", "M880 486 L910 455"), ("d", 880, 486, 4.5), ("d", 910, 455, 4.5)],
              (813, 410, 918, 491), "round", "round"))
    return S


def svg_of(shape, color):
    sid, name, els, (x0, y0, x1, y1), cap, join = shape
    pad = W * 2 + 2
    vx, vy, vw, vh = x0 - pad, y0 - pad, (x1 - x0) + 2 * pad, (y1 - y0) + 2 * pad
    st = f'stroke="{color}" stroke-width="{W}" stroke-linecap="{cap}" stroke-linejoin="{join}"'
    body = []
    for e in els:
        if e[0] == "p":
            body.append(f'<path d="{e[1]}" fill="none" {st}/>')
        elif e[0] == "f":
            body.append(f'<path d="{e[1]}" fill="{color}" fill-rule="evenodd" fill-opacity="{e[2]}"/>')
        elif e[0] == "R":
            if e[3] > 0:
                body.append(f'<circle cx="{f(e[1])}" cy="{f(e[2])}" r="{f(e[3])}" fill="none" stroke="{color}" stroke-width="{e[4]}" stroke-opacity="{e[5]}"/>')
        elif e[0] == "c":
            body.append(f'<circle cx="{f(e[1])}" cy="{f(e[2])}" r="{f(e[3])}" fill="none" {st}/>')
        else:
            body.append(f'<circle cx="{f(e[1])}" cy="{f(e[2])}" r="{f(e[3])}" fill="{color}"/>')
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{f(vx)} {f(vy)} {f(vw)} {f(vh)}" '
           f'width="{f(vw)}" height="{f(vh)}">' + "".join(body) + "</svg>")
    return svg, vw, vh


def render_png(svg, vw, vh):
    doc = fitz.open(stream=svg.encode("utf-8"), filetype="svg")
    page = doc[0]
    z = K * 1.0
    pix = page.get_pixmap(matrix=fitz.Matrix(z * vw / page.rect.width, z * vh / page.rect.height), alpha=True)
    return Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGBA")


def main():
    os.makedirs(SVG_DIR, exist_ok=True)
    out = []
    now = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None).isoformat(timespec="milliseconds") + "Z"
    for sh in shapes():
        hexv = MASTER
        svg, vw, vh = svg_of(sh, hexv)
        aid = f"abs-{sh[0]}"
        open(os.path.join(SVG_DIR, f"{sh[0]}.svg"), "w", encoding="utf-8").write(svg)
        im = render_png(svg, vw, vh)
        d = os.path.join(LIB_DIR, aid)
        os.makedirs(d, exist_ok=True)
        im.save(os.path.join(d, "original.png"))
        im.save(os.path.join(d, "image.webp"), "WEBP", lossless=True, quality=100, method=6)
        pv = im.copy()
        pv.thumbnail((512, 512), Image.LANCZOS)
        pv.save(os.path.join(d, "preview.webp"), "WEBP", lossless=True, method=6)
        meta = {
            "id": aid, "name": sh[1], "category": "abstract", "status": "approved",
            "tags": ["абстракция"], "formats": [], "safeZone": None, "author": "GamePush",
            "createdAt": now, "updatedAt": now, "source": {"type": "uploaded", "origin": f"{sh[0]}.svg"},
            "original": "original.png", "width": im.width, "height": im.height, "hasAlpha": True,
            "dominant": hexv, "bytes": os.path.getsize(os.path.join(d, "image.webp")),
        }
        json.dump(meta, open(os.path.join(d, "meta.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        out.append((aid, meta, d))
        print(aid, im.size)
    if "--upload" in sys.argv:
        import subprocess, tempfile
        i = sys.argv.index("--upload")
        url, login, pw = sys.argv[i + 1:i + 4]
        jar = os.path.join(tempfile.gettempdir(), "gp-abs-cookies.txt")
        subprocess.run(["curl", "-s", "-f", "-c", jar, "-X", "POST", url + "/api/login", "-H", "content-type: application/json",
                        "-d", json.dumps({"login": login, "password": pw})], check=True, stdout=subprocess.DEVNULL)
        for aid, meta, d in out:
            mf = os.path.join(tempfile.gettempdir(), "gp-abs-meta.json")
            open(mf, "w", encoding="utf-8").write(json.dumps(meta, ensure_ascii=False))
            r = subprocess.run(["curl", "-s", "-m", "120", "-o", os.devnull, "-w", "%{http_code}", "-b", jar, url + "/api/assets",
                                "-F", f"image=@{os.path.join(d, 'image.webp')};type=image/webp",
                                "-F", f"preview=@{os.path.join(d, 'preview.webp')};type=image/webp",
                                "-F", f"meta=<{mf};type=application/json"], capture_output=True, text=True)
            print("upload", aid, r.stdout)
        os.remove(jar)


if __name__ == "__main__":
    main()
