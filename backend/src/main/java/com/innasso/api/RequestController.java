package com.innasso.api;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Future;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.security.Principal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Demandes et devis (C04, C05, P05, P06). */
@RestController
@RequestMapping("/api/v1")
class RequestController {
    enum ServiceMode { AT_HOME, AT_WORKSHOP, REMOTE }

    record RequestCreate(@NotBlank String category, @NotBlank @Size(max = 200) String title,
                         @NotBlank @Size(max = 4000) String description, @NotNull ServiceMode serviceMode,
                         @Size(max = 300) String address, @Size(max = 100) String district, @NotBlank @Size(max = 100) String city,
                         @DecimalMin("-90") @DecimalMax("90") Double latitude,
                         @DecimalMin("-180") @DecimalMax("180") Double longitude,
                         @Min(0) @Max(999_999_999) Long budgetMin, @Min(0) @Max(999_999_999) Long budgetMax,
                         LocalDate desiredDate, Map<Long, @Size(max = 500) String> fields) {}

    record MyRequest(long id, String category, String title, String description, String serviceMode, String address,
                     String district, String city, Long budgetMin, Long budgetMax, LocalDate desiredDate, String status,
                     int quotesCount, OffsetDateTime createdAt) {}

    /** Vue du prestataire : quartier et distance seulement. L'adresse exacte n'est donnée qu'une fois le devis accepté. */
    record OpenRequest(long id, String category, String title, String description, String serviceMode, String district,
                       String city, Double distanceKm, Long budgetMin, Long budgetMax, LocalDate desiredDate,
                       OffsetDateTime createdAt, String myQuoteStatus, Map<String, String> fields) {}
    private record OpenRow(long id, String category, String title, String description, String serviceMode, String district,
                           String city, Double distanceKm, Long budgetMin, Long budgetMax, LocalDate desiredDate,
                           OffsetDateTime createdAt, String myQuoteStatus) {}

    record QuoteCreate(@NotNull @Positive @Max(999_999_999) Long amount, @Future OffsetDateTime availableAt,
                       @Min(0) @Max(365) Integer estimatedDays, @Size(max = 2000) String message) {}
    record QuoteView(long id, long providerId, String firstName, String lastName, double averageRating, int reviewsCount,
                     Integer experienceYears, long amount, OffsetDateTime availableAt, Integer estimatedDays, String message, String status) {}
    record Created(long id) {}

    private record FieldRule(long id, String label, String fieldType, boolean isRequired, String options) {}
    private record RequestRow(long id, long clientId, long categoryId, String title, String status) {}
    private record QuoteRow(long id, long requestId, long providerId, String status) {}

    /** Demandes ouvertes qu'un prestataire vérifié peut voir : son métier, et sa zone (ou sa ville si une position manque). */
    static final String VISIBLE = """
            FROM service_requests r
            JOIN users u ON u.id = :me
            JOIN provider_profiles p ON p.user_id = u.id AND p.verification_status = 'APPROVED' AND p.accepts_new_requests
            JOIN provider_categories pc ON pc.provider_id = u.id AND pc.category_id = r.category_id
            JOIN service_categories c ON c.id = r.category_id
            WHERE r.status IN ('PUBLISHED','QUOTED')
              AND (r.service_mode = 'REMOTE'
                   OR CASE WHEN r.location IS NOT NULL AND u.location IS NOT NULL
                           THEN ST_DWithin(r.location, u.location, p.intervention_radius_km * 1000)
                           ELSE lower(r.city) = lower(u.city) END)
            """;

    private final JdbcClient db;
    private final Notifier notifier;

    RequestController(JdbcClient db, Notifier notifier) {
        this.db = db;
        this.notifier = notifier;
    }

    @PostMapping("/requests")
    @PreAuthorize("hasRole('CLIENT')")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Created create(Principal me, @Valid @RequestBody RequestCreate r) {
        if ((r.latitude() == null) != (r.longitude() == null)) throw ApiException.invalid("Position incomplète.");
        if (r.budgetMin() != null && r.budgetMax() != null && r.budgetMax() < r.budgetMin()) {
            throw ApiException.invalid("Le budget maximum doit dépasser le minimum.");
        }
        var categoryId = db.sql("SELECT id FROM service_categories WHERE code = :c AND parent_id IS NOT NULL AND is_active")
                .param("c", r.category()).query(Long.class).optional().orElseThrow(() -> ApiException.invalid("Métier inconnu."));
        var values = r.fields() == null ? Map.<Long, String>of() : r.fields();
        var rules = db.sql("SELECT id, label, field_type, is_required, options::text AS options FROM category_fields WHERE category_id = :c AND is_active")
                .param("c", categoryId).query(FieldRule.class).list();
        if (!rules.stream().map(FieldRule::id).toList().containsAll(values.keySet())) {
            throw ApiException.invalid("Une information ne correspond pas à ce métier.");
        }
        rules.forEach(rule -> check(rule, values.get(rule.id())));

        var id = db.sql("""
                INSERT INTO service_requests(client_id, category_id, title, description, service_mode, address, district, city,
                                             latitude, longitude, budget_min, budget_max, desired_date)
                VALUES (:me, :c, :title, :description, :mode, :address, :district, :city, :lat, :lng, :min, :max, :date) RETURNING id""")
                .param("me", Long.valueOf(me.getName())).param("c", categoryId).param("title", r.title().strip())
                .param("description", r.description().strip()).param("mode", r.serviceMode().name()).param("address", r.address())
                .param("district", r.district()).param("city", r.city().strip()).param("lat", r.latitude()).param("lng", r.longitude())
                .param("min", r.budgetMin()).param("max", r.budgetMax()).param("date", r.desiredDate()).query(Long.class).single();
        values.forEach((field, value) -> {
            if (value != null && !value.isBlank()) {
                db.sql("INSERT INTO request_field_values(request_id, field_id, value) VALUES (:r, :f, :v)")
                        .param("r", id).param("f", field).param("v", value.strip()).update();
            }
        });
        return new Created(id);
    }

    @GetMapping("/requests")
    @PreAuthorize("hasRole('CLIENT')")
    List<MyRequest> mine(Principal me) {
        return db.sql("""
                SELECT r.id, c.code AS category, r.title, r.description, r.service_mode, r.address, r.district, r.city, r.budget_min,
                       r.budget_max, r.desired_date, r.status, (SELECT count(*) FROM quotes q WHERE q.request_id = r.id) AS quotes_count, r.created_at
                FROM service_requests r JOIN service_categories c ON c.id = r.category_id WHERE r.client_id = :me ORDER BY r.id DESC LIMIT 100""")
                .param("me", Long.valueOf(me.getName())).query(MyRequest.class).list();
    }

    @PostMapping("/requests/{id}/cancel")
    @PreAuthorize("hasRole('CLIENT')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void cancel(Principal me, @PathVariable long id) {
        var r = lockMine(me, id);
        requireOpen(r);
        db.sql("UPDATE service_requests SET status = 'CANCELLED', updated_at = now() WHERE id = :id").param("id", id).update();
        rejectPending(r, "La demande « " + r.title() + " » a été annulée.");
    }

    @GetMapping("/me/provider/requests")
    List<OpenRequest> open(Principal me) {
        var rows = db.sql("""
                SELECT r.id, c.code AS category, r.title, r.description, r.service_mode, r.district, r.city,
                       round((ST_Distance(r.location, u.location) / 1000)::numeric, 1) AS distance_km,
                       r.budget_min, r.budget_max, r.desired_date, r.created_at,
                       (SELECT q.status FROM quotes q WHERE q.request_id = r.id AND q.provider_id = u.id) AS my_quote_status
                """ + VISIBLE + " ORDER BY r.id DESC LIMIT 50")
                .param("me", Long.valueOf(me.getName())).query(OpenRow.class).list();
        return rows.stream().map(r -> {
            var fields = new java.util.LinkedHashMap<String, String>();
            db.sql("SELECT f.label, v.value FROM request_field_values v JOIN category_fields f ON f.id = v.field_id WHERE v.request_id = :r ORDER BY f.sort_order")
                    .param("r", r.id()).query(rs -> { fields.put(rs.getString(1), rs.getString(2)); });
            return new OpenRequest(r.id(), r.category(), r.title(), r.description(), r.serviceMode(), r.district(), r.city(),
                    r.distanceKm(), r.budgetMin(), r.budgetMax(), r.desiredDate(), r.createdAt(), r.myQuoteStatus(), fields);
        }).toList();
    }

    @PostMapping("/requests/{id}/quotes")
    @PreAuthorize("hasRole('PROVIDER')")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Created quote(Principal me, @PathVariable long id, @Valid @RequestBody QuoteCreate q) {
        var provider = Long.valueOf(me.getName());
        // Verrou sur la demande : elle ne peut pas être conclue pendant l'envoi du devis.
        var r = db.sql("SELECT r.id, r.client_id, r.category_id, r.title, r.status " + VISIBLE + " AND r.id = :id FOR UPDATE OF r")
                .param("me", provider).param("id", id).query(RequestRow.class).optional()
                .orElseThrow(() -> ApiException.notFound("Cette demande n'est pas ouverte à votre profil."));
        var quoteId = db.sql("""
                INSERT INTO quotes(request_id, provider_id, amount, available_at, estimated_days, message)
                VALUES (:r, :p, :amount, :at, :days, :message) ON CONFLICT (request_id, provider_id) DO NOTHING RETURNING id""")
                .param("r", id).param("p", provider).param("amount", q.amount()).param("at", q.availableAt())
                .param("days", q.estimatedDays()).param("message", q.message()).query(Long.class).optional()
                .orElseThrow(() -> ApiException.conflict("Vous avez déjà envoyé un devis pour cette demande."));
        db.sql("UPDATE service_requests SET status = 'QUOTED', updated_at = now() WHERE id = :id").param("id", id).update();
        notifier.notify(r.clientId(), "QUOTE_RECEIVED", "Nouveau devis", "Vous avez reçu un devis pour « " + r.title() + " ».");
        return new Created(quoteId);
    }

    @GetMapping("/requests/{id}/quotes")
    @PreAuthorize("hasRole('CLIENT')")
    List<QuoteView> quotes(Principal me, @PathVariable long id) {
        var mine = db.sql("SELECT count(*) FROM service_requests WHERE id = :id AND client_id = :me")
                .param("id", id).param("me", Long.valueOf(me.getName())).query(Integer.class).single();
        if (mine == 0) throw ApiException.notFound("Demande introuvable.");
        return db.sql("""
                SELECT q.id, q.provider_id, u.first_name, u.last_name, p.average_rating, p.reviews_count, p.experience_years,
                       q.amount, q.available_at, q.estimated_days, q.message, q.status
                FROM quotes q JOIN users u ON u.id = q.provider_id JOIN provider_profiles p ON p.user_id = u.id
                WHERE q.request_id = :id ORDER BY q.amount, q.id""").param("id", id).query(QuoteView.class).list();
    }

    @PostMapping("/quotes/{id}/accept")
    @PreAuthorize("hasRole('CLIENT')")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Created accept(Principal me, @PathVariable long id) {
        var requestId = db.sql("SELECT request_id FROM quotes WHERE id = :id").param("id", id).query(Long.class).optional()
                .orElseThrow(() -> ApiException.notFound("Devis introuvable."));
        var r = lockMine(me, requestId);
        requireOpen(r);
        var q = db.sql("SELECT id, request_id, provider_id, status FROM quotes WHERE id = :id").param("id", id).query(QuoteRow.class).single();
        if (!q.status().equals("PENDING")) throw ApiException.conflict("Ce devis n'est plus valable.");
        var available = db.sql("SELECT count(*) FROM users u JOIN provider_profiles p ON p.user_id = u.id WHERE u.id = :p AND u.status = 'ACTIVE' AND p.verification_status = 'APPROVED'")
                .param("p", q.providerId()).query(Integer.class).single();
        if (available == 0) throw ApiException.conflict("Ce prestataire n'est plus disponible.");

        db.sql("UPDATE quotes SET status = 'ACCEPTED', responded_at = now() WHERE id = :id").param("id", id).update();
        db.sql("UPDATE service_requests SET status = 'CONFIRMED', updated_at = now() WHERE id = :id").param("id", r.id()).update();
        rejectPending(r, "Le client a choisi un autre prestataire pour « " + r.title() + " ».");
        var booking = db.sql("""
                INSERT INTO bookings(request_id, quote_id, client_id, provider_id, title, service_mode, address, district, scheduled_start, final_amount)
                SELECT r.id, q.id, r.client_id, q.provider_id, r.title, r.service_mode, r.address, r.district, q.available_at, q.amount
                FROM quotes q JOIN service_requests r ON r.id = q.request_id WHERE q.id = :id RETURNING id""")
                .param("id", id).query(Long.class).single();
        notifier.notify(q.providerId(), "QUOTE_ACCEPTED", "Devis accepté", "Votre devis pour « " + r.title() + " » est accepté.");
        return new Created(booking);
    }

    private RequestRow lockMine(Principal me, long id) {
        return db.sql("SELECT id, client_id, category_id, title, status FROM service_requests WHERE id = :id AND client_id = :me FOR UPDATE")
                .param("id", id).param("me", Long.valueOf(me.getName())).query(RequestRow.class).optional()
                .orElseThrow(() -> ApiException.notFound("Demande introuvable."));
    }

    private static void requireOpen(RequestRow r) {
        if (!List.of("PUBLISHED", "QUOTED").contains(r.status())) throw ApiException.conflict("Cette demande est déjà close.");
    }

    private void rejectPending(RequestRow r, String body) {
        db.sql("UPDATE quotes SET status = 'REJECTED', responded_at = now() WHERE request_id = :r AND status = 'PENDING' RETURNING provider_id")
                .param("r", r.id()).query(Long.class).list()
                .forEach(p -> notifier.notify(p, "QUOTE_REJECTED", "Devis non retenu", body));
    }

    private static void check(FieldRule rule, String value) {
        if (value == null || value.isBlank()) {
            if (rule.isRequired()) throw ApiException.invalid("Information à compléter : " + rule.label() + ".");
            return;
        }
        var ok = switch (rule.fieldType()) {
            case "NUMBER" -> value.strip().matches("-?[0-9]{1,12}([.,][0-9]{1,4})?");
            case "BOOLEAN" -> value.strip().matches("true|false");
            case "DATE" -> {
                try {
                    LocalDate.parse(value.strip());
                    yield true;
                } catch (java.time.format.DateTimeParseException e) {
                    yield false;
                }
            }
            case "SELECT" -> List.of(tools.jackson.databind.json.JsonMapper.shared().readValue(rule.options(), String[].class)).contains(value.strip());
            default -> true;
        };
        if (!ok) throw ApiException.invalid("Réponse incorrecte : " + rule.label() + ".");
    }
}
