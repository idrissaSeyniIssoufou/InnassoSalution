# -*- coding: utf-8 -*-
"""Extrait les sections 7 (besoins) et 10 (architecture) du cahier des charges."""
from docx import Document

d = Document("cahier_des_charges_plateforme_services.docx")

start = None
for i, p in enumerate(d.paragraphs):
    if p.style.name == "Heading 1" and p.text.strip().startswith("7."):
        start = i
        break

out = []
for p in d.paragraphs[start:]:
    t = p.text.strip()
    if not t:
        continue
    style = p.style.name
    if style == "Heading 1" and t.startswith("11."):
        break
    prefix = ""
    if style.startswith("Heading"):
        prefix = "#" * int(style.split()[-1]) + " "
    elif style == "List Paragraph":
        prefix = "  - "
    out.append(prefix + t)

print("\n".join(out))
