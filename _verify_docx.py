# -*- coding: utf-8 -*-
from docx import Document
from docx.oxml.ns import qn

path = r'C:\PrjInnassoSolution\cahier_des_charges_plateforme_services.docx'
doc = Document(path)

print("=== PARAGRAPHES 85+ ===")
started = False
for i, p in enumerate(doc.paragraphs):
    if p.style.name == "Heading 1" and p.text.strip().startswith("11."):
        started = True
    if started:
        txt = p.text.strip()
        if txt or p.style.name.startswith("Heading"):
            print(f"[{i}] ({p.style.name}) {txt[:110]}")

print("\n=== TABLEAUX ===")
for ti, t in enumerate(doc.tables):
    header = [c.text.strip().replace("\n", " / ")[:30] for c in t.rows[0].cells]
    print(f"T{ti}: {len(t.rows)} lignes x {len(t.columns)} cols | {header}")
    if ti >= 9:
        print("   dernière ligne:", [c.text.strip()[:40] for c in t.rows[-1].cells])

print("\n=== IMAGES ===")
shapes = doc.inline_shapes
print("Nombre d'images inline:", len(shapes))
for i, sh in enumerate(shapes):
    print(f"  image {i}: {sh.width.inches:.2f} x {sh.height.inches:.2f} in")

print("\n=== SECTION 11 TEXT CHECK ===")
for key in ["11.1 Modèle conceptuel", "11.2 Modèle logique", "Tableau 11.7", "Figure 11.6"]:
    print(key, "->", any(key in p.text for p in doc.paragraphs) or any(key in c.text for t in doc.tables for r in t.rows for c in r.cells))

# check body order around section 11
body = doc.element.body
from lxml import etree
print("\n=== ORDRE BODY autour de la section 11 ===")
found = False
for child in body.iterchildren():
    if child.tag == qn('w:p'):
        txt = ''.join(child.itertext()).strip()
        if txt.startswith("11. Modèle"):
            found = True
        if found:
            if child.tag == qn('w:p'):
                print("P:", txt[:80])
            elif child.tag == qn('w:tbl'):
                print("TABLE")
            if txt.startswith("12. Modèle"):
                break
    elif found and child.tag == qn('w:tbl'):
        print("TABLE")
