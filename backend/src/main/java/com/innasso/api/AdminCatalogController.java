package com.innasso.api;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.security.Principal;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.json.JsonMapper;

/** Gestion du catalogue (A03) : métiers ouverts ou fermés, niveau de vérification et questions posées au client. */
@RestController
@RequestMapping("/api/v1/admin/categories")
class AdminCatalogController {
    record Family(long id, String name) {}
    record Trade(long id, String code, String name, String description, long familyId, String verificationLevel, boolean active,
                 int providersCount, List<Question> fields) {}
    record Question(Long id, @NotBlank @Size(max = 150) String label, @NotNull @Pattern(regexp = "TEXT|NUMBER|DATE|SELECT|BOOLEAN") String type,
                    boolean required, List<@NotBlank @Size(max = 100) String> options) {}
    record Catalog(List<Family> families, List<Trade> trades) {}
    record TradeUpdate(@NotBlank @Size(max = 150) String name, @Size(max = 500) String description, @NotNull Long familyId,
                       @NotNull @Pattern(regexp = "STANDARD|ENHANCED|PROFESSIONAL") String verificationLevel, @NotNull Boolean active,
                       @NotNull @Size(max = 20) List<@Valid @NotNull Question> fields) {}
    record Created(long id) {}

    private record TradeRow(long id, String code, String name, String description, long familyId, String verificationLevel, boolean active, int providersCount) {}
    private record FieldRow(long id, long categoryId, String label, String fieldType, boolean isRequired, String options) {}

    private final JdbcClient db;
    private final JsonMapper json;

    AdminCatalogController(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    @GetMapping
    Catalog catalog() {
        var fields = db.sql("SELECT id, category_id, label, field_type, is_required, options::text AS options FROM category_fields WHERE is_active ORDER BY sort_order, id")
                .query(FieldRow.class).list().stream().collect(Collectors.groupingBy(FieldRow::categoryId));
        var trades = db.sql("""
                SELECT c.id, c.code, c.name, c.description, c.parent_id AS family_id, c.verification_level, c.is_active AS active,
                       (SELECT count(*) FROM provider_categories pc WHERE pc.category_id = c.id) AS providers_count
                FROM service_categories c WHERE c.parent_id IS NOT NULL ORDER BY c.is_active DESC, c.sort_order, c.id""")
                .query(TradeRow.class).list().stream()
                .map(t -> new Trade(t.id(), t.code(), t.name(), t.description(), t.familyId(), t.verificationLevel(), t.active(), t.providersCount(),
                        fields.getOrDefault(t.id(), List.of()).stream().map(f -> new Question(f.id(), f.label(), f.fieldType(), f.isRequired(),
                                f.options() == null ? null : List.of(json.readValue(f.options(), String[].class)))).toList()))
                .toList();
        return new Catalog(db.sql("SELECT id, name FROM service_categories WHERE parent_id IS NULL ORDER BY sort_order, id").query(Family.class).list(), trades);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Created add(Principal me, @Valid @RequestBody TradeUpdate t) {
        requireFamily(t.familyId());
        var code = Normalizer.normalize(t.name().strip(), Normalizer.Form.NFD).replaceAll("\\p{M}", "")
                .toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]+", "_").replaceAll("^_|_$", "");
        if (code.isEmpty()) throw ApiException.invalid("Donnez un nom à ce métier.");
        var id = db.sql("""
                INSERT INTO service_categories(parent_id, code, name, description, verification_level, is_active, sort_order)
                VALUES (:p, :c, :n, :d, :l, :a, (SELECT coalesce(max(sort_order), 0) + 1 FROM service_categories WHERE parent_id IS NOT NULL))
                ON CONFLICT (code) DO NOTHING RETURNING id""")
                .param("p", t.familyId()).param("c", code.substring(0, Math.min(50, code.length()))).param("n", t.name().strip())
                .param("d", t.description()).param("l", t.verificationLevel()).param("a", t.active()).query(Long.class).optional()
                .orElseThrow(() -> ApiException.conflict("Ce métier existe déjà."));
        saveFields(id, t.fields());
        audit(me, "CATEGORY_CREATED", id, t);
        return new Created(id);
    }

    @PutMapping("/{id}")
    @Transactional
    void update(Principal me, @PathVariable long id, @Valid @RequestBody TradeUpdate t) {
        requireFamily(t.familyId());
        if (db.sql("""
                UPDATE service_categories SET parent_id = :p, name = :n, description = :d, verification_level = :l, is_active = :a, updated_at = now()
                WHERE id = :id AND parent_id IS NOT NULL""")
                .param("p", t.familyId()).param("n", t.name().strip()).param("d", t.description()).param("l", t.verificationLevel())
                .param("a", t.active()).param("id", id).update() == 0) {
            throw ApiException.notFound("Métier introuvable.");
        }
        saveFields(id, t.fields());
        // Les prestataires déjà vérifiés le restent ; le nouveau niveau vaut pour les prochains dossiers.
        db.sql("""
                UPDATE provider_profiles p SET verification_level = (
                    SELECT CASE WHEN bool_or(c.verification_level = 'PROFESSIONAL') THEN 'PROFESSIONAL'
                                WHEN bool_or(c.verification_level = 'ENHANCED') THEN 'ENHANCED' ELSE 'STANDARD' END
                    FROM provider_categories pc JOIN service_categories c ON c.id = pc.category_id WHERE pc.provider_id = p.user_id)
                WHERE p.user_id IN (SELECT provider_id FROM provider_categories WHERE category_id = :id)""").param("id", id).update();
        audit(me, "CATEGORY_UPDATED", id, t);
    }

    /** Une question retirée, ou dont le type change, est archivée : les réponses déjà données gardent leur sens. */
    private void saveFields(long category, List<Question> questions) {
        var current = db.sql("SELECT id, category_id, label, field_type, is_required, options::text AS options FROM category_fields WHERE category_id = :c AND is_active FOR UPDATE")
                .param("c", category).query(FieldRow.class).list().stream().collect(Collectors.toMap(FieldRow::id, f -> f));
        var kept = new ArrayList<Long>();
        int order = 0;
        for (var q : questions) {
            order++;
            var select = q.type().equals("SELECT");
            if (select && (q.options() == null || q.options().size() < 2)) throw ApiException.invalid("« " + q.label() + " » : donnez au moins deux choix.");
            var options = select ? json.writeValueAsString(q.options().stream().map(String::strip).distinct().toList()) : null;
            var old = q.id() == null ? null : current.get(q.id());
            if (q.id() != null && old == null) throw ApiException.conflict("Ce métier a changé entre-temps. Actualisez la page.");
            if (old != null && old.fieldType().equals(q.type())) {
                kept.add(old.id());
                db.sql("UPDATE category_fields SET label = :l, is_required = :r, options = cast(:o AS jsonb), sort_order = :s WHERE id = :id")
                        .param("l", q.label().strip()).param("r", q.required()).param("o", options).param("s", order).param("id", old.id()).update();
            } else {
                db.sql("INSERT INTO category_fields(category_id, label, field_type, is_required, options, sort_order) VALUES (:c, :l, :t, :r, cast(:o AS jsonb), :s)")
                        .param("c", category).param("l", q.label().strip()).param("t", q.type()).param("r", q.required()).param("o", options).param("s", order).update();
            }
        }
        current.keySet().stream().filter(f -> !kept.contains(f)).forEach(f ->
                db.sql("UPDATE category_fields SET is_active = FALSE WHERE id = :id").param("id", f).update());
    }

    private void requireFamily(long id) {
        if (db.sql("SELECT count(*) FROM service_categories WHERE id = :id AND parent_id IS NULL").param("id", id).query(Integer.class).single() == 0) {
            throw ApiException.invalid("Famille inconnue.");
        }
    }

    private void audit(Principal me, String action, long id, TradeUpdate t) {
        db.sql("INSERT INTO audit_logs(user_id, action, entity_type, entity_id, new_values) VALUES (:u, :a, 'service_categories', :id, cast(:v AS jsonb))")
                .param("u", Long.valueOf(me.getName())).param("a", action).param("id", id).param("v", json.writeValueAsString(t)).update();
    }
}
