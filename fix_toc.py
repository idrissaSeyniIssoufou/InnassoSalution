# -*- coding: utf-8 -*-
"""Remplit le champ TOC « Sommaire » déjà présent dans le document.

Le document d'origine contient un contrôle de contenu (w:sdt, alias
« Sommaire ») qui encapsule un champ TOC dont le résultat mis en cache est
vide : la page du sommaire apparaît donc blanche.

Ce script :
  1. porte l'instruction du champ à TOC \\o "1-3" (titres de niveau 1 à 3) ;
  2. remplit le résultat mis en cache avec la liste des titres ;
  3. ajoute le niveau hiérarchique manquant au style Heading 3 ;
  4. active la mise à jour automatique des champs à l'ouverture.

Ainsi le sommaire s'affiche immédiatement et Word le régénère avec la
pagination réelle dès l'ouverture.
"""
import os
import shutil
from datetime import datetime

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

BASE = os.path.dirname(os.path.abspath(__file__))
DOC = os.path.join(BASE, "cahier_des_charges_plateforme_services.docx")
XML_SPACE = "{http://www.w3.org/XML/1998/namespace}space"


# ---------------------------------------------------------------------------
# Fabriques d'éléments
# ---------------------------------------------------------------------------
def make_rpr(bold=False, size_half_pt=20, color="262626"):
    rpr = OxmlElement("w:rPr")
    fonts = OxmlElement("w:rFonts")
    for attr in ("w:ascii", "w:hAnsi", "w:cs"):
        fonts.set(qn(attr), "Arial")
    rpr.append(fonts)
    if bold:
        rpr.append(OxmlElement("w:b"))
        rpr.append(OxmlElement("w:bCs"))
    col = OxmlElement("w:color")
    col.set(qn("w:val"), color)
    rpr.append(col)
    for tag in ("w:sz", "w:szCs"):
        el = OxmlElement(tag)
        el.set(qn("w:val"), str(size_half_pt))
        rpr.append(el)
    return rpr


def make_run_text(text, bold=False, size_half_pt=20, color="262626"):
    r = OxmlElement("w:r")
    r.append(make_rpr(bold, size_half_pt, color))
    t = OxmlElement("w:t")
    t.set(XML_SPACE, "preserve")
    t.text = text
    r.append(t)
    return r


def make_fld_char(kind, dirty=False):
    r = OxmlElement("w:r")
    f = OxmlElement("w:fldChar")
    f.set(qn("w:fldCharType"), kind)
    if dirty:
        f.set(qn("w:dirty"), "true")
    r.append(f)
    return r


def make_instr(text):
    r = OxmlElement("w:r")
    it = OxmlElement("w:instrText")
    it.set(XML_SPACE, "preserve")
    it.text = text
    r.append(it)
    return r


def make_entry_p(text, level):
    """Paragraphe d'entrée du sommaire (résultat du champ TOC)."""
    p = OxmlElement("w:p")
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
    ind.set(qn("w:left"), str(int((level - 1) * 0.28 * 1440)))
    pPr.append(ind)
    p.append(pPr)

    bold = level == 1
    p.append(make_run_text(text, bold=bold,
                           size_half_pt=21 if bold else 20,
                           color="1F4E79" if bold else "262626"))
    return p


# ---------------------------------------------------------------------------
def main():
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup = os.path.join(BASE, "sauvegardes",
                          "cahier_des_charges_%s.docx" % stamp)
    os.makedirs(os.path.dirname(backup), exist_ok=True)
    shutil.copy2(DOC, backup)
    print("Sauvegarde :", backup)

    doc = Document(DOC)
    body = doc.element.body

    # --- 1. Niveau hiérarchique des styles de titre -----------------------
    for name, lvl in (("Heading 1", 0), ("Heading 2", 1),
                      ("Heading 3", 2), ("Heading 4", 3)):
        for style in doc.styles:
            if style.name != name:
                continue
            pPr = style.element.find(qn("w:pPr"))
            if pPr is None:
                pPr = OxmlElement("w:pPr")
                style.element.append(pPr)
            if pPr.find(qn("w:outlineLvl")) is None:
                ol = OxmlElement("w:outlineLvl")
                ol.set(qn("w:val"), str(lvl))
                pPr.append(ol)
                print("outlineLvl ajouté :", name, "=", lvl)

    # --- 2. Titres à référencer (hors paragraphes du sommaire) -----------
    titles = []
    for p in doc.paragraphs:
        if p.style.name in ("Heading 1", "Heading 2", "Heading 3"):
            txt = p.text.strip()
            if txt:
                titles.append((int(p.style.name.split()[-1]), txt))
    print("Titres :", len(titles))

    # --- 3. Localiser le contrôle de contenu du sommaire -----------------
    sdt = None
    for el in body.iter(qn("w:sdt")):
        alias = el.find(qn("w:sdtPr") + "/" + qn("w:alias"))
        if alias is not None and alias.get(qn("w:val")) == "Sommaire":
            sdt = el
            break
    if sdt is None:
        raise RuntimeError("Contrôle de contenu « Sommaire » introuvable")

    content = sdt.find(qn("w:sdtContent"))
    for child in list(content):
        content.remove(child)

    # --- 4. Reconstruire le champ TOC et son résultat --------------------
    first = OxmlElement("w:p")
    first.append(make_fld_char("begin", dirty=True))
    first.append(make_instr(' TOC \\o "1-3" \\h \\z \\u '))
    first.append(make_fld_char("separate"))
    first.append(make_run_text(titles[0][1], bold=True, size_half_pt=21,
                               color="1F4E79"))
    content.append(first)

    for lvl, txt in titles[1:]:
        content.append(make_entry_p(txt, lvl))

    # le champ se termine dans le dernier paragraphe
    content[-1].append(make_fld_char("end"))

    # --- 5. Mise à jour automatique des champs ---------------------------
    settings = doc.settings.element
    uf = settings.find(qn("w:updateFields"))
    if uf is None:
        uf = OxmlElement("w:updateFields")
        settings.append(uf)
    uf.set(qn("w:val"), "true")

    doc.save(DOC)
    print("Sommaire rempli :", len(titles), "entrées")
    print("Document :", DOC)


if __name__ == "__main__":
    main()
