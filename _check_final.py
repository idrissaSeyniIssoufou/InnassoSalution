# -*- coding: utf-8 -*-
"""Contrôle final : polices, images, integrite du paquet."""
import os
import zipfile

from docx import Document
from docx.shared import Pt

DOC = 'cahier_des_charges_plateforme_services.docx'
d = Document(DOC)

print("=== FONTS des paragraphes de la section 11 ===")
started = False
for p in d.paragraphs:
    if p.style.name == "Heading 1" and p.text.strip().startswith("11."):
        started = True
    if started and p.text.strip():
        runs = [(r.text[:25], r.font.name, r.font.size.pt if r.font.size else None) for r in p.runs if r.text.strip()]
        print(f"{p.style.name:12s} | {p.text[:45]!r}")
        for r in runs[:2]:
            print("             run:", r)
    if started and p.style.name == "Heading 1" and p.text.strip().startswith("12."):
        break

print("\n=== IMAGES EMBARQUEES ===")
with zipfile.ZipFile(DOC) as z:
    media = [n for n in z.namelist() if n.startswith('word/media/')]
    for m in sorted(media):
        print(" ", m, z.getinfo(m).file_size, "octets")

print("\n=== INTEGRITE ZIP ===")
with zipfile.ZipFile(DOC) as z:
    bad = z.testzip()
    print("testzip:", bad or "OK")

print("\n=== DIMENSIONS DES IMAGES DANS LE DOC ===")
for i, sh in enumerate(d.inline_shapes):
    print(f"  image {i+1}: {sh.width.inches:.2f} x {sh.height.inches:.2f} in")

print("\n=== TAILLE DOCUMENT ===")
print(os.path.getsize(DOC), "octets")
