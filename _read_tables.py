# -*- coding: utf-8 -*-
"""Affiche les tableaux du cahier des charges avec leur section."""
from docx import Document
from docx.oxml.ns import qn

d = Document("cahier_des_charges_plateforme_services.docx")

# associer chaque tableau au dernier titre rencontré
tables = []
current_h1 = ""
current_h2 = ""
body = d.element.body
for child in body.iterchildren():
    if child.tag == qn("w:p"):
        texts = child.findall(".//" + qn("w:t"))
        txt = "".join(t.text or "" for t in texts).strip()
        pPr = child.find(qn("w:pPr"))
        style = None
        if pPr is not None:
            ps = pPr.find(qn("w:pStyle"))
            if ps is not None:
                style = ps.get(qn("w:val"))
        if style == "Heading1" and txt:
            current_h1 = txt
            current_h2 = ""
        elif style == "Heading2" and txt:
            current_h2 = txt
    elif child.tag == qn("w:tbl"):
        tables.append((current_h1, current_h2, child))

from docx.table import Table
for i, (h1, h2, el) in enumerate(tables):
    t = Table(el, d)
    print("=" * 70)
    print(f"TABLE {i} | {h1} > {h2} | {len(t.rows)}x{len(t.columns)}")
    for r in t.rows[:14]:
        cells = []
        for c in r.cells:
            v = " ".join(c.text.split())
            cells.append(v[:45])
        print("   |", " | ".join(cells))
    if len(t.rows) > 14:
        print(f"   ... ({len(t.rows)} lignes)")
