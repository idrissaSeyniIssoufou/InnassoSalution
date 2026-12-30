package com.innasso.api;

import java.util.List;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.json.JsonMapper;

/** Métiers proposés, avec les questions propres à chacun. */
@RestController
class CatalogController {
    record Category(String code, String name, String description, String family, String verificationLevel, List<Field> fields) {}
    record Field(long id, String label, String type, boolean required, List<String> options) {}

    private record CategoryRow(long id, String code, String name, String description, String family, String verificationLevel) {}
    private record FieldRow(long id, long categoryId, String label, String fieldType, boolean isRequired, String options) {}

    private final JdbcClient db;
    private final JsonMapper json;

    CatalogController(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    @GetMapping("/api/v1/categories")
    List<Category> categories() {
        var fields = db.sql("SELECT id, category_id, label, field_type, is_required, options::text AS options FROM category_fields WHERE is_active ORDER BY sort_order, id")
                .query(FieldRow.class).list().stream().collect(Collectors.groupingBy(FieldRow::categoryId));
        return db.sql("""
                SELECT c.id, c.code, c.name, c.description, p.name AS family, c.verification_level
                FROM service_categories c JOIN service_categories p ON p.id = c.parent_id
                WHERE c.is_active AND p.is_active ORDER BY p.sort_order, c.sort_order""")
                .query(CategoryRow.class).list().stream()
                .map(c -> new Category(c.code(), c.name(), c.description(), c.family(), c.verificationLevel(),
                        fields.getOrDefault(c.id(), List.of()).stream().map(this::field).toList()))
                .toList();
    }

    private Field field(FieldRow f) {
        var options = f.options() == null ? null : List.of(json.readValue(f.options(), String[].class));
        return new Field(f.id(), f.label(), f.fieldType(), f.isRequired(), options);
    }
}
