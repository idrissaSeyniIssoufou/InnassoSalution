-- Catalogue du MVP : trois métiers, avec leurs champs propres.
INSERT INTO service_categories(code, name, sort_order) VALUES
    ('MECANIQUE_MOBILITE', 'Mécanique et mobilité', 1),
    ('ARTISANAT_BATIMENT', 'Artisanat et bâtiment', 2),
    ('SERVICES_PERSONNE',  'Services à la personne', 3);

INSERT INTO service_categories(parent_id, code, name, description, verification_level, sort_order)
SELECT p.id, c.code, c.name, c.description, c.level, c.sort_order
FROM (VALUES
    ('MECANIQUE_MOBILITE', 'MECANICIEN', 'Mécanicien', 'Voiture et moto',             'STANDARD', 1),
    ('ARTISANAT_BATIMENT', 'MENUISIER',  'Menuisier',  'Meubles, portes, réparations', 'STANDARD', 2),
    ('SERVICES_PERSONNE',  'NOUNOU',     'Nounou',     'Garde d’enfants à domicile',   'ENHANCED', 3)
) AS c(parent, code, name, description, level, sort_order)
JOIN service_categories p ON p.code = c.parent;

INSERT INTO category_fields(category_id, label, field_type, is_required, options, sort_order)
SELECT c.id, f.label, f.type, f.required, f.options::jsonb, f.sort_order
FROM (VALUES
    ('MECANICIEN', 'Marque et modèle',  'TEXT',   TRUE,  NULL, 1),
    ('MECANICIEN', 'Année',             'NUMBER', FALSE, NULL, 2),
    ('MENUISIER',  'De quoi s’agit-il', 'SELECT', TRUE,  '["Fabrication","Réparation"]', 1),
    ('MENUISIER',  'Dimensions',        'TEXT',   FALSE, NULL, 2),
    ('MENUISIER',  'Bois souhaité',     'TEXT',   FALSE, NULL, 3),
    ('NOUNOU',     'Âge des enfants',   'TEXT',   TRUE,  NULL, 1),
    ('NOUNOU',     'Horaires',          'TEXT',   TRUE,  NULL, 2),
    ('NOUNOU',     'Rythme',            'SELECT', TRUE,  '["Une fois","Chaque semaine","Tous les jours"]', 3)
) AS f(code, label, type, required, options, sort_order)
JOIN service_categories c ON c.code = f.code;

-- Taux provisoire : la fourchette du cahier des charges est de 10 à 20 %.
INSERT INTO platform_settings(setting_key, value, description)
VALUES ('commission_rate', '15', 'Commission de la plateforme, en pourcentage du montant payé');
