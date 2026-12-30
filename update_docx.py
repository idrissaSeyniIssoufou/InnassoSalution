# -*- coding: utf-8 -*-
"""Met à jour le cahier des charges avec le MCD et le MLD détaillés."""
import os
import shutil
from datetime import datetime

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

from model_data import (
    TABLES, ASSOCIATIONS, MCD_ATTRS, DISPLAY, INDEXES,
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DOC_PATH = os.path.join(BASE_DIR, "cahier_des_charges_plateforme_services.docx")
MCD_DIR = os.path.join(BASE_DIR, "mcd")

HEADER_FILL = "1F4E79"
BORDER_COLOR = "BFBFBF"
TEXT_COLOR = "262626"
CAPTION_COLOR = "595959"
TOTAL_WIDTH = 9638  # twips, largeur utile du document

# ---------------------------------------------------------------------------
# Styles
# ---------------------------------------------------------------------------

def get_style(doc, name):
    for s in doc.styles:
        if s.name == name:
            return s
    raise KeyError(name)


STYLES = {}

# ---------------------------------------------------------------------------
# Helpers de mise en forme
# ---------------------------------------------------------------------------

def set_cell_bg(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = tcPr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tcPr.append(shd)
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=55, left=90, bottom=55, right=90):
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = tcPr.find(qn("w:tcMar"))
    if tcMar is None:
        tcMar = OxmlElement("w:tcMar")
        tcPr.append(tcMar)
    for tag, val in (("w:top", top), ("w:left", left),
                     ("w:bottom", bottom), ("w:right", right)):
        el = tcMar.find(qn(tag))
        if el is None:
            el = OxmlElement(tag)
            tcMar.append(el)
        el.set(qn("w:w"), str(val))
        el.set(qn("w:type"), "dxa")


def write_cell(cell, text="", lines=None, bold=False, color=None,
               size=9, font="Arial", align=None, italic=False):
    cell.text = ""
    p = cell.paragraphs[0]
    pf = p.paragraph_format
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)
    pf.line_spacing = 1.0
    if align is not None:
        p.alignment = align
    items = lines if lines is not None else [text]
    first = True
    for item in items:
        if not first:
            p.add_run().add_break()
        run = p.add_run(str(item))
        run.font.name = font
        run.font.size = Pt(size)
        run.bold = bold
        run.italic = italic
        if color:
            run.font.color.rgb = RGBColor.from_string(color)
        first = False


def set_table_borders(table, color=BORDER_COLOR, sz=4):
    tblPr = table._tbl.tblPr
    borders = tblPr.find(qn("w:tblBorders"))
    if borders is None:
        borders = OxmlElement("w:tblBorders")
        tblPr.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = borders.find(qn("w:" + edge))
        if el is None:
            el = OxmlElement("w:" + edge)
            borders.append(el)
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), str(sz))
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), color)


def set_table_width(table, width=TOTAL_WIDTH):
    tblPr = table._tbl.tblPr
    tblW = tblPr.find(qn("w:tblW"))
    if tblW is None:
        tblW = OxmlElement("w:tblW")
        tblPr.append(tblW)
    tblW.set(qn("w:type"), "dxa")
    tblW.set(qn("w:w"), str(width))


def set_col_widths(table, widths):
    table.autofit = False
    tblPr = table._tbl.tblPr
    layout = tblPr.find(qn("w:tblLayout"))
    if layout is None:
        layout = OxmlElement("w:tblLayout")
        tblPr.append(layout)
    layout.set(qn("w:type"), "fixed")

    grid = table._tbl.find(qn("w:tblGrid"))
    if grid is not None:
        for gc in list(grid):
            grid.remove(gc)
        for w in widths:
            gc = OxmlElement("w:gridCol")
            gc.set(qn("w:w"), str(w))
            grid.append(gc)

    for row in table.rows:
        for idx, w in enumerate(widths):
            cell = row.cells[idx]
            tcPr = cell._tc.get_or_add_tcPr()
            tcW = tcPr.find(qn("w:tcW"))
            if tcW is None:
                tcW = OxmlElement("w:tcW")
                tcPr.append(tcW)
            tcW.set(qn("w:type"), "dxa")
            tcW.set(qn("w:w"), str(w))


def add_table(doc, headers, rows, widths, header_size=9, body_size=9,
              code_cols=(), cant_split=True):
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    set_table_width(table)
    set_table_borders(table)

    hdr = table.rows[0]
    trPr = hdr._tr.get_or_add_trPr()
    trPr.append(OxmlElement("w:tblHeader"))
    for i, h in enumerate(headers):
        cell = hdr.cells[i]
        write_cell(cell, h, bold=True, color="FFFFFF", size=header_size,
                   align=WD_ALIGN_PARAGRAPH.CENTER)
        set_cell_bg(cell, HEADER_FILL)
        set_cell_margins(cell)

    for row_data in rows:
        row = table.add_row()
        if cant_split:
            row._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
        for i, value in enumerate(row_data):
            cell = row.cells[i]
            lines = value if isinstance(value, list) else None
            text = "" if lines is not None else str(value)
            write_cell(
                cell,
                text=text,
                lines=lines,
                size=body_size,
                font="Consolas" if i in code_cols else "Arial",
            )
            set_cell_margins(cell)

    set_col_widths(table, widths)
    return table._tbl


# ---------------------------------------------------------------------------
# Helpers de contenu
# ---------------------------------------------------------------------------

def add_heading(doc, text, level):
    p = doc.add_paragraph(style=STYLES["Heading %d" % level])
    run = p.add_run(text)
    if level >= 3:
        run.bold = True
    return p._p


def add_para(doc, text="", bold=False, italic=False, size=11,
             color=None, align=None, space_before=0, space_after=6):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(space_before)
    pf.space_after = Pt(space_after)
    if align is not None:
        p.alignment = align
    if text:
        run = p.add_run(text)
        run.font.name = "Arial"
        run.font.size = Pt(size)
        run.bold = bold
        run.italic = italic
        if color:
            run.font.color.rgb = RGBColor.from_string(color)
    return p._p


def add_caption(doc, text):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_before = Pt(8)
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.keep_with_next = True
    run = p.add_run(text)
    run.font.name = "Arial"
    run.font.size = Pt(9.5)
    run.bold = True
    run.font.color.rgb = RGBColor.from_string(HEADER_FILL)
    return p._p


def add_figure(doc, filename, caption):
    path = os.path.join(MCD_DIR, filename)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.keep_with_next = True
    p.add_run().add_picture(path, width=Inches(6.35))

    cap = doc.add_paragraph()
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    cap.paragraph_format.space_after = Pt(12)
    run = cap.add_run(caption)
    run.font.name = "Arial"
    run.font.size = Pt(8.5)
    run.italic = True
    run.font.color.rgb = RGBColor.from_string(CAPTION_COLOR)
    return [p._p, cap._p]


def display_entity(name):
    if " (" in name:
        base, role = name.split(" (", 1)
        return DISPLAY.get(base, base) + " (" + role
    return DISPLAY.get(name, name)


def mld_lines(table_def):
    lines = []
    for (name, typ, cons, _desc) in table_def["columns"]:
        if not name:
            lines.append("[%s]" % cons.replace("->", "→"))
            continue
        parts = [p.strip() for p in cons.split(",")]
        parts = [p for p in parts if p and p.upper() != "NULL"]
        cons_txt = ", ".join(parts).replace("->", "→")
        if cons_txt:
            lines.append("%s %s  [%s]" % (name, typ, cons_txt))
        else:
            lines.append("%s %s" % (name, typ))
    return lines


# ---------------------------------------------------------------------------
# Règles de gestion
# ---------------------------------------------------------------------------
RULES = [
    ("RG01", "Un utilisateur possède un seul rôle (client, prestataire ou administrateur) ; les droits sont contrôlés côté API et dans le back-office."),
    ("RG02", "Un prestataire possède un profil professionnel unique et un portefeuille unique."),
    ("RG03", "Une demande appartient à un seul client et à une seule catégorie ; elle peut recevoir plusieurs devis."),
    ("RG04", "Un prestataire ne peut envoyer qu'un seul devis par demande (contrainte d'unicité sur request_id et provider_id)."),
    ("RG05", "Un devis accepté peut générer au plus une mission ; une mission peut aussi être créée par réservation directe, sans demande ni devis."),
    ("RG06", "Une mission est conclue par un client et réalisée par un prestataire ; elle ne peut être évaluée qu'une seule fois."),
    ("RG07", "Un avis est obligatoirement lié à une mission terminée ; sa note est comprise entre 1 et 5."),
    ("RG08", "Le montant d'une transaction est la somme de la commission plateforme et du montant reversé au prestataire ; le taux de commission est paramétrable dans platform_settings."),
    ("RG09", "Le solde du portefeuille est crédité du montant prestataire à la confirmation du paiement et débité lors d'un retrait."),
    ("RG10", "Un retrait ne peut excéder le solde disponible du portefeuille ; il est traité par un administrateur."),
    ("RG11", "Un litige est rattaché à une mission et suivi par un administrateur ; sa clôture enregistre une résolution."),
    ("RG12", "Les champs dynamiques d'une demande sont définis par la catégorie (category_fields) ; une seule valeur est autorisée par champ et par demande."),
    ("RG13", "Les actions sensibles (validation KYC, paiement, remboursement, retrait, modération) sont journalisées dans audit_logs."),
    ("RG14", "La suppression d'une demande entraîne la suppression en cascade de ses pièces jointes et valeurs de champs ; les autres suppressions sont restreintes."),
]

FIGURES = [
    ("view1.png", "Figure 11.1 – MCD, vue 1 : référentiel, comptes et profils prestataire"),
    ("view2.png", "Figure 11.2 – MCD, vue 2 : demandes, devis et missions"),
    ("view3.png", "Figure 11.3 – MCD, vue 3 : missions, messagerie et notifications"),
    ("view4.png", "Figure 11.4 – MCD, vue 4 : avis, favoris et litiges"),
    ("view5.png", "Figure 11.5 – MCD, vue 5 : finance et portefeuille"),
    ("view6.png", "Figure 11.6 – MCD, vue 6 : abonnements, mise en avant et administration"),
]


# ---------------------------------------------------------------------------
# Programme principal
# ---------------------------------------------------------------------------

def main():
    global STYLES

    # Sauvegarde de l'original
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup = os.path.join(BASE_DIR, "sauvegardes", "cahier_des_charges_%s.docx" % stamp)
    os.makedirs(os.path.dirname(backup), exist_ok=True)
    shutil.copy2(DOC_PATH, backup)
    print("Sauvegarde :", backup)

    doc = Document(DOC_PATH)
    for name in ("Heading 1", "Heading 2", "Heading 3"):
        STYLES[name] = get_style(doc, name)

    # Mise à jour de la version du document
    try:
        info = doc.tables[0]
        if info.rows[0].cells[0].text.strip() == "Version":
            info.rows[0].cells[1].text = "1.1 (ajout du MCD et du MLD)"
    except Exception:
        pass

    # 1. Repérer la section 11
    p_title = None
    p_intro = None
    p_next = None
    for i, p in enumerate(doc.paragraphs):
        if p.style.name == "Heading 1" and p.text.strip().startswith("11."):
            p_title = p
            p_intro = doc.paragraphs[i + 1]
            # paragraph after the old table
            p_next = doc.paragraphs[i + 2]
            break
    if p_title is None:
        raise RuntimeError("Section 11 introuvable")

    # 2. Mettre à jour le paragraphe d'introduction
    p_intro.text = (
        "Cette section présente le modèle conceptuel de données (MCD), qui décrit les entités, "
        "leurs attributs et les associations avec leurs cardinalités, puis le modèle logique de "
        "données (MLD), qui en donne la traduction relationnelle en tables, clés et contraintes. "
        "Le modèle couvre l'ensemble des besoins fonctionnels du cahier des charges : comptes et "
        "rôles, catalogue et champs dynamiques, profils et vérification des prestataires, demandes, "
        "devis, missions, messagerie, avis, paiements, portefeuille, litiges et administration. "
        "Le script SQL complet (PostgreSQL / PostGIS) pourra être dérivé directement du MLD et est "
        "fourni séparément en annexe technique."
    )

    # 3. Supprimer l'ancien tableau de synthèse (Entité / Rôle)
    old_tbl = None
    for t in doc.tables:
        try:
            if (t.rows[0].cells[0].text.strip() == "Entité"
                    and len(t.columns) == 2
                    and "users" in t.rows[1].cells[0].text):
                old_tbl = t
                break
        except Exception:
            continue
    if old_tbl is not None:
        old_tbl._tbl.getparent().remove(old_tbl._tbl)
        print("Ancien tableau de synthèse supprimé.")

    elements = []

    # ------------------------------------------------------------------
    # 11.1 MCD
    # ------------------------------------------------------------------
    elements.append(add_heading(doc, "11.1 Modèle conceptuel de données (MCD)", 2))
    elements.append(add_para(doc,
        "Le MCD est présenté en six vues pour rester lisible. Les entités de référence, déjà "
        "détaillées dans une autre vue, sont grisées ; les entités métier sont en bleu. Les "
        "cardinalités sont notées (min,max) : (1,1) signifie « exactement un », (0,1) « zéro ou "
        "un » et (0,N) « zéro ou plusieurs ». La première cardinalité se rapporte à l'entité de "
        "départ du lien, la seconde à l'entité d'arrivée. Les mentions entre parenthèses (client, "
        "prestataire, administrateur, expéditeur, destinataire) précisent le rôle joué par "
        "l'utilisateur dans l'association."
    ))

    elements.append(add_heading(doc, "11.1.1 Schémas du MCD", 3))
    elements.append(add_para(doc,
        "Les six vues ci-dessous couvrent l'ensemble du modèle. Elles se lisent indépendamment ; "
        "les entités grisées servent de repères et sont décrites dans la vue où elles apparaissent "
        "en bleu. Les abréviations PK et FK désignent respectivement les clés primaires et "
        "étrangères."
    ))
    for filename, caption in FIGURES:
        elements.extend(add_figure(doc, filename, caption))

    # ------------------------------------------------------------------
    # 11.1.2 Entités
    # ------------------------------------------------------------------
    elements.append(add_heading(doc, "11.1.2 Entités et attributs", 3))
    elements.append(add_para(doc,
        "Le tableau ci-dessous reprend les entités du MCD, leur correspondance avec les tables du "
        "MLD et leurs attributs principaux. Les attributs sont donnés sous leur forme conceptuelle "
        "(français) ; le MLD utilise des noms physiques en anglais (snake_case). Les mentions (PK) "
        "et (FK) indiquent les clés primaires et étrangères."
    ))
    elements.append(add_caption(doc, "Tableau 11.1 – Entités du MCD et attributs principaux"))
    rows = []
    for t in TABLES:
        ent = t["entity"]
        rows.append([
            DISPLAY[ent],
            t["name"],
            MCD_ATTRS[ent],
            t["desc"],
        ])
    elements.append(add_table(
        doc,
        ["Entité", "Table MLD", "Attributs principaux", "Description"],
        rows,
        [1600, 1900, 3800, 2338],
        body_size=8.5,
        code_cols=(1,),
    ))

    # ------------------------------------------------------------------
    # 11.1.3 Associations
    # ------------------------------------------------------------------
    elements.append(add_heading(doc, "11.1.3 Associations et cardinalités", 3))
    elements.append(add_para(doc,
        "Le tableau suivant décrit l'ensemble des associations du MCD, y compris celles qui ne "
        "figurent pas sur les schémas pour des raisons de lisibilité. Les cardinalités sont "
        "exprimées aux deux extrémités de chaque association."
    ))
    elements.append(add_caption(doc, "Tableau 11.2 – Associations et cardinalités du MCD"))
    assoc_rows = []
    for code, name, e1, c1, e2, c2, desc in ASSOCIATIONS:
        assoc_rows.append([code, name, display_entity(e1), c1,
                           display_entity(e2), c2, desc])
    elements.append(add_table(
        doc,
        ["Code", "Association", "Entité 1", "Card. 1", "Entité 2", "Card. 2", "Règle"],
        assoc_rows,
        [600, 1300, 1500, 620, 1500, 620, 3498],
        body_size=8.5,
        code_cols=(0,),
    ))

    # ------------------------------------------------------------------
    # 11.2 MLD
    # ------------------------------------------------------------------
    elements.append(add_heading(doc, "11.2 Modèle logique de données (MLD)", 2))
    elements.append(add_para(doc,
        "Le MLD traduit le MCD en relations (tables) respectant la troisième forme normale (3FN). "
        "Chaque entité devient une table ; les associations 1,N et 0,N sont traduites par des clés "
        "étrangères, et les associations N,N par des tables de jointure lorsque nécessaire. Les "
        "identifiants techniques sont des BIGSERIAL. Les noms de tables et de colonnes sont en "
        "anglais snake_case, conformément aux conventions de l'API REST et de PostgreSQL. Les "
        "types sont ceux de PostgreSQL ; les recherches géographiques s'appuient sur l'extension "
        "PostGIS."
    ))

    elements.append(add_heading(doc, "11.2.1 Schéma relationnel", 3))
    elements.append(add_para(doc,
        "Le schéma relationnel est présenté par domaine fonctionnel. Pour chaque table, la colonne "
        "« Colonnes et types » liste les attributs dans l'ordre de création, avec leurs contraintes "
        "principales. La colonne « Rôle » rappelle la fonction de la table dans le modèle."
    ))

    domains = [
        ("Domaine 1 – Utilisateurs, catalogue et profils prestataire",
         "Tableau 11.3 – Schéma relationnel : utilisateurs, catalogue et profils",
         TABLES[0:7]),
        ("Domaine 2 – Demandes, devis, missions et messagerie",
         "Tableau 11.4 – Schéma relationnel : demandes, devis, missions et messagerie",
         TABLES[7:14]),
        ("Domaine 3 – Avis, finance et administration",
         "Tableau 11.5 – Schéma relationnel : avis, finance et administration",
         TABLES[14:24]),
    ]
    for domain_title, caption, tables in domains:
        elements.append(add_para(doc, domain_title, bold=True, size=10.5,
                                 color=HEADER_FILL, space_before=6, space_after=4))
        elements.append(add_caption(doc, caption))
        rows = []
        for t in tables:
            rows.append([t["name"], mld_lines(t), t["desc"]])
        elements.append(add_table(
            doc,
            ["Table", "Colonnes et types", "Rôle"],
            rows,
            [1500, 5900, 2238],
            body_size=8,
            code_cols=(0, 1),
        ))

    # ------------------------------------------------------------------
    # 11.2.2 Contraintes et index
    # ------------------------------------------------------------------
    elements.append(add_heading(doc, "11.2.2 Contraintes d'intégrité et index", 3))
    elements.append(add_para(doc,
        "Les contraintes ci-dessous complètent le schéma relationnel. Elles garantissent "
        "l'unicité des données métier, la cohérence des énumérations et des montants, ainsi que "
        "la performance des recherches et des jointures."
    ))
    elements.append(add_caption(doc, "Tableau 11.6 – Contraintes d'intégrité, index et triggers"))
    elements.append(add_table(
        doc,
        ["Type", "Élément", "Description"],
        [[typ, el, desc] for typ, el, desc in INDEXES],
        [700, 3700, 5238],
        body_size=8.5,
        code_cols=(0,),
    ))

    # ------------------------------------------------------------------
    # 11.2.3 Règles de gestion
    # ------------------------------------------------------------------
    elements.append(add_heading(doc, "11.2.3 Règles de gestion", 3))
    elements.append(add_para(doc,
        "Les règles de gestion suivantes précisent les invariants métier qui ne peuvent pas "
        "toujours être exprimés par de simples contraintes SQL. Elles devront être implémentées "
        "dans la couche service de l'API et couvertes par les tests."
    ))
    elements.append(add_caption(doc, "Tableau 11.7 – Règles de gestion"))
    elements.append(add_table(
        doc,
        ["Code", "Règle"],
        [[code, rule] for code, rule in RULES],
        [700, 8938],
        body_size=9,
        code_cols=(0,),
    ))

    # 4. Déplacer les éléments juste avant le paragraphe suivant (section 12)
    ref = p_next._p
    for el in elements:
        ref.addprevious(el)

    doc.save(DOC_PATH)
    print("Document mis à jour :", DOC_PATH)
    print("Éléments insérés :", len(elements))


if __name__ == "__main__":
    main()
