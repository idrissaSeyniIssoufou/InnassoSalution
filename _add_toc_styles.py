# -*- coding: utf-8 -*-
"""Ajoute les styles TOC 1/2/3 pour que la table des matières régénérée
par Word conserve la même présentation que le sommaire mis en cache."""
import os
import shutil
from datetime import datetime

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

BASE = os.path.dirname(os.path.abspath(__file__))
DOC = os.path.join(BASE, "cahier_des_charges_plateforme_services.docx")

TOC_STYLES = [
    # (id, nom, taille 1/2 pt, gras, couleur, retrait gauche twips)
    ("TOC1", "toc 1", 21, True, "1F4E79", 0),
    ("TOC2", "toc 2", 20, False, "262626", 403),
    ("TOC3", "toc 3", 20, False, "262626", 806),
]


def build_style(style_id, name, sz, bold, color, indent):
    st = OxmlElement("w:style")
    st.set(qn("w:type"), "paragraph")
    st.set(qn("w:styleId"), style_id)

    n = OxmlElement("w:name")
    n.set(qn("w:val"), name)
    st.append(n)

    based = OxmlElement("w:basedOn")
    based.set(qn("w:val"), "Normal")
    st.append(based)

    nxt = OxmlElement("w:next")
    nxt.set(qn("w:val"), "Normal")
    st.append(nxt)

    prio = OxmlElement("w:uiPriority")
    prio.set(qn("w:val"), "39")
    st.append(prio)

    st.append(OxmlElement("w:unhideWhenUsed"))

    pPr = OxmlElement("w:pPr")

    tabs = OxmlElement("w:tabs")
    tab = OxmlElement("w:tab")
    tab.set(qn("w:val"), "right")
    tab.set(qn("w:leader"), "dot")
    tab.set(qn("w:pos"), "9638")
    tabs.append(tab)
    pPr.append(tabs)

    spacing = OxmlElement("w:spacing")
    spacing.set(qn("w:before"), "0")
    spacing.set(qn("w:after"), "20")
    spacing.set(qn("w:line"), "240")
    spacing.set(qn("w:lineRule"), "auto")
    pPr.append(spacing)

    ind = OxmlElement("w:ind")
    ind.set(qn("w:left"), str(indent))
    pPr.append(ind)

    st.append(pPr)

    rPr = OxmlElement("w:rPr")
    fonts = OxmlElement("w:rFonts")
    for attr in ("w:ascii", "w:hAnsi", "w:cs"):
        fonts.set(qn(attr), "Arial")
    rPr.append(fonts)
    if bold:
        rPr.append(OxmlElement("w:b"))
        rPr.append(OxmlElement("w:bCs"))
    col = OxmlElement("w:color")
    col.set(qn("w:val"), color)
    rPr.append(col)
    for tag in ("w:sz", "w:szCs"):
        el = OxmlElement(tag)
        el.set(qn("w:val"), str(sz))
        rPr.append(el)
    st.append(rPr)
    return st


def main():
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup = os.path.join(BASE, "sauvegardes",
                          "cahier_des_charges_%s.docx" % stamp)
    shutil.copy2(DOC, backup)
    print("Sauvegarde :", backup)

    doc = Document(DOC)
    root = doc.styles.element
    existing = {st.style_id for st in doc.styles}

    for style_id, name, sz, bold, color, indent in TOC_STYLES:
        if style_id in existing:
            print("déjà présent :", style_id)
            continue
        root.append(build_style(style_id, name, sz, bold, color, indent))
        print("style ajouté :", style_id, "->", name)

    doc.save(DOC)
    print("Document :", DOC)


if __name__ == "__main__":
    main()
