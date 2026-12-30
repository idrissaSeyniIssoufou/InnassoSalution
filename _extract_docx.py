from docx import Document

path = r'C:\PrjInnassoSolution\cahier_des_charges_plateforme_services.docx'
doc = Document(path)

print("=== PARAGRAPHS ===")
for i, p in enumerate(doc.paragraphs):
    txt = p.text.strip()
    if txt:
        print(f"[{i}] ({p.style.name}) {txt}")

print("\n=== TABLES ===")
for ti, t in enumerate(doc.tables):
    print(f"--- Table {ti}: {len(t.rows)} rows x {len(t.columns)} cols ---")
    for ri, row in enumerate(t.rows):
        cells = [c.text.strip().replace('\n', ' | ') for c in row.cells]
        print(f"  R{ri}: {cells}")
