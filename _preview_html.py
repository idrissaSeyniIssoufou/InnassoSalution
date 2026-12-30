# -*- coding: utf-8 -*-
"""Génère un aperçu HTML du docx (images en data URI) pour contrôle visuel."""
import base64
import os
import mammoth

BASE = os.path.dirname(os.path.abspath(__file__))
DOC = os.path.join(BASE, "cahier_des_charges_plateforme_services.docx")
OUT = os.path.join(BASE, "_preview.html")


def convert_image(image):
    with image.open() as f:
        data = f.read()
    b64 = base64.b64encode(data).decode("ascii")
    return {"src": "data:%s;base64,%s" % (image.content_type, b64)}


with open(DOC, "rb") as f:
    result = mammoth.convert_to_html(f, convert_image=mammoth.images.img_element(convert_image))

css = """
body { font-family: Arial, sans-serif; font-size: 11pt; margin: 0; padding: 24px 40px;
       background: #f3f3f3; color: #000; }
.page { background: #fff; max-width: 830px; margin: 0 auto; padding: 48px 60px;
        box-shadow: 0 2px 8px rgba(0,0,0,.15); }
h1 { color: #1F4E79; font-size: 18pt; }
h2 { color: #2E75B6; font-size: 14pt; }
h3 { color: #1F4D78; font-size: 12pt; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 16px; font-size: 9pt; }
td, th { border: 1px solid #BFBFBF; padding: 4px 6px; vertical-align: top; }
th { background: #1F4E79; color: #fff; }
img { max-width: 100%; height: auto; display: block; margin: 6px auto; }
p { margin: 6px 0; }
"""

html = ("<!DOCTYPE html><html><head><meta charset='utf-8'>"
        "<title>Aperçu cahier des charges</title><style>%s</style></head>"
        "<body><div class='page'>%s</div></body></html>" % (css, result.value))

with open(OUT, "w", encoding="utf-8") as f:
    f.write(html)

print("HTML:", OUT)
print("Taille:", os.path.getsize(OUT))
print("Messages:", result.messages[:5])
