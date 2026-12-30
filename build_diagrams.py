# -*- coding: utf-8 -*-
"""Génère les schémas MCD (fichiers .dot + .png) avec Graphviz."""
import os
import subprocess
from model_data import TABLES, ASSOCIATIONS, VIEWS, DIAGRAM_ATTRS, DISPLAY

DOT = r"C:\Program Files\Graphviz\bin\dot.exe"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mcd")
os.makedirs(OUT, exist_ok=True)

TABLE_BY_ENTITY = {t["entity"]: t for t in TABLES}
ASSOC_BY_CODE = {a[0]: a for a in ASSOCIATIONS}


def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def node_id(entity):
    return "n_" + TABLE_BY_ENTITY[entity]["name"]


def entity_label(entity, reference=False):
    table = TABLE_BY_ENTITY[entity]["name"]
    title_bg = "#7F7F7F" if reference else "#1F4E79"
    sub_bg = "#F2F2F2" if reference else "#DEEAF6"
    sub_fg = "#595959" if reference else "#1F4E79"
    rows = "".join(
        f'<TR><TD ALIGN="LEFT" BGCOLOR="#FFFFFF"><FONT POINT-SIZE="8">{esc(attr)}</FONT></TD></TR>'
        for attr in DIAGRAM_ATTRS[entity]
    )
    return (
        "<<TABLE BORDER=\"0\" CELLBORDER=\"1\" CELLSPACING=\"0\" CELLPADDING=\"4\" COLOR=\"#BFBFBF\">"
        f'<TR><TD BGCOLOR="{title_bg}" ALIGN="CENTER"><FONT COLOR="white" POINT-SIZE="10"><B>{esc(DISPLAY[entity])}</B></FONT></TD></TR>'
        f'<TR><TD BGCOLOR="{sub_bg}" ALIGN="CENTER"><FONT COLOR="{sub_fg}" POINT-SIZE="7">{esc(table)}</FONT></TD></TR>'
        f"{rows}</TABLE>>"
    )


def build_dot(view):
    lines = []
    lines.append("digraph MCD {")
    lines.append(
        '  graph [rankdir=TB, splines=true, nodesep=0.38, ranksep=0.62, '
        'fontname="Arial", fontsize=10, bgcolor="white", pad=0.2];'
    )
    lines.append('  node [fontname="Arial", shape=plaintext, margin=0];')
    lines.append(
        '  edge [fontname="Arial", fontsize=7, color="#8C8C8C", penwidth=1.0, dir=none];'
    )

    references = set(view.get("reference", []))
    for ent in view["entities"]:
        lines.append(
            f'  {node_id(ent)} [label={entity_label(ent, ent in references)}];'
        )

    for code in view["edges"]:
        _, name, e1, c1, e2, c2, _ = ASSOC_BY_CODE[code]
        n1 = node_id(e1.split(" (")[0])
        n2 = node_id(e2.split(" (")[0])
        role1 = e1.split(" (")[1][:-1] if " (" in e1 else ""
        role2 = e2.split(" (")[1][:-1] if " (" in e2 else ""
        role_txt = ""
        if role1 and role2:
            role_txt = f" ({role1} / {role2})"
        elif role1:
            role_txt = f" ({role1})"
        elif role2:
            role_txt = f" ({role2})"
        label = f"{name}{role_txt}\\n({c1}) — ({c2})"
        lines.append(
            f'  {n1} -> {n2} [label="{esc(label)}", fontcolor="#404040", '
            f'labelfontsize=7, labeldistance=1.15];'
        )

    lines.append("}")
    return "\n".join(lines)


def crop_whitespace(path, padding=18):
    from PIL import Image, ImageChops
    img = Image.open(path).convert("RGB")
    bg = Image.new("RGB", img.size, (255, 255, 255))
    diff = ImageChops.difference(img, bg)
    bbox = diff.getbbox()
    if not bbox:
        return
    left = max(0, bbox[0] - padding)
    top = max(0, bbox[1] - padding)
    right = min(img.width, bbox[2] + padding)
    bottom = min(img.height, bbox[3] + padding)
    img.crop((left, top, right, bottom)).save(path)


def main():
    for view in VIEWS:
        dot_src = build_dot(view)
        dot_path = os.path.join(OUT, view["key"] + ".dot")
        png_path = os.path.join(OUT, view["key"] + ".png")
        with open(dot_path, "w", encoding="utf-8") as f:
            f.write(dot_src)
        subprocess.run(
            [DOT, "-Tpng", "-Gdpi=220", "-o", png_path, dot_path],
            check=True,
        )
        crop_whitespace(png_path)
        print("OK", view["key"], png_path)


if __name__ == "__main__":
    main()
