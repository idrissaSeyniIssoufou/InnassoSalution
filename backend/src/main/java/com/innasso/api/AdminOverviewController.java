package com.innasso.api;

import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Consultation du back-office : utilisateurs, demandes et missions, finances, indicateurs (A02, A04, A06, A07). */
@RestController
@RequestMapping("/api/v1/admin")
class AdminOverviewController {
    enum Period { WEEKS, MONTH, YEAR }
    enum Stage { NO_QUOTE, QUOTED, SCHEDULED, IN_PROGRESS, COMPLETED, CANCELLED }

    /** more = il existe une page suivante. */
    record Page<T>(List<T> items, boolean more) {
        static <T> Page<T> of(List<T> rows) { return new Page<>(rows.subList(0, Math.min(SIZE, rows.size())), rows.size() > SIZE); }
    }
    record UserRow(long id, String firstName, String lastName, String phone, String role, String status, OffsetDateTime createdAt, int missionsCount) {}
    record Activity(Long requestId, Long bookingId, String title, String category, String clientName, String providerName,
                    OffsetDateTime createdAt, int quotesCount, String stage) {}
    record ActivityList(List<Activity> items, boolean more, int waiting) {}
    record QuoteRow(String providerName, long amount, OffsetDateTime availableAt, String status) {}
    record DetailRow(Long requestId, Long bookingId, String title, String category, String description, String clientName, String clientPhone,
                     String providerName, String providerPhone, String district, String city, Long budgetMin, Long budgetMax, LocalDate desiredDate,
                     OffsetDateTime scheduledStart, OffsetDateTime startedAt, OffsetDateTime completedAt, Long amount, String cancelReason,
                     String paymentMethod, String paymentStatus) {}
    record Detail(DetailRow info, Map<String, String> fields, List<QuoteRow> quotes) {}
    record Reminder(int notified) {}
    record MessageRow(long id, String senderName, String content, UUID imageFileId, OffsetDateTime createdAt) {}
    record Finance(BigDecimal rate, long commissions, long volume) {}
    record TransactionRow(long id, String title, String providerName, String paymentMethod, long amount, long commissionAmount, long providerAmount,
                          String status, OffsetDateTime createdAt) {}
    record Figures(int activeProviders, int requests, int requestsQuoted, int requestsBooked, BigDecimal rating, int reviews) {}
    record Point(LocalDate start, int missions) {}
    record TradeFigures(String name, int missions, BigDecimal rating, int disputes) {}
    record Indicators(Figures figures, List<Point> points, List<TradeFigures> trades) {}

    private static final int SIZE = 50;
    private static final String LIMIT = " LIMIT " + (SIZE + 1) + " OFFSET :offset";
    private static final String TODAY = "(now() AT TIME ZONE 'Africa/Niamey')::date";

    /** Une ligne par demande, avec sa mission s'il y en a une, et une ligne par réservation directe. */
    private static final String ACTIVITY = """
            WITH activity AS (
                SELECT r.id AS request_id, b.id AS booking_id, r.title, r.category_id, r.client_id, b.provider_id, r.created_at, n.quotes_count,
                       CASE WHEN b.id IS NOT NULL THEN b.status WHEN r.status = 'CANCELLED' THEN 'CANCELLED'
                            WHEN n.quotes_count = 0 THEN 'NO_QUOTE' ELSE 'QUOTED' END AS stage
                FROM service_requests r LEFT JOIN bookings b ON b.request_id = r.id
                CROSS JOIN LATERAL (SELECT count(*) AS quotes_count FROM quotes q WHERE q.request_id = r.id) n
                UNION ALL
                SELECT NULL, b.id, b.title, p.category_id, b.client_id, b.provider_id, b.created_at, 0, b.status
                FROM bookings b JOIN service_packages p ON p.id = b.package_id WHERE b.request_id IS NULL)
            """;

    private final JdbcClient db;
    private final Notifier notifier;

    AdminOverviewController(JdbcClient db, Notifier notifier) {
        this.db = db;
        this.notifier = notifier;
    }

    @GetMapping("/users")
    Page<UserRow> users(@RequestParam(defaultValue = "") String q, @RequestParam(required = false) String role,
                        @RequestParam(required = false) String status, @RequestParam(defaultValue = "0") int page) {
        return Page.of(db.sql("""
                SELECT u.id, u.first_name, u.last_name, u.phone, u.role, u.status, u.created_at,
                       (SELECT count(*) FROM bookings b WHERE (b.client_id = u.id OR b.provider_id = u.id) AND b.status <> 'CANCELLED') AS missions_count
                FROM users u
                WHERE (cast(:role AS text) IS NULL OR u.role = :role) AND (cast(:status AS text) IS NULL OR u.status = :status)
                  AND (:q = '' OR strpos(lower(u.first_name || ' ' || u.last_name), lower(:q)) > 0 OR strpos(u.phone, replace(:q, ' ', '')) > 0)
                ORDER BY u.id DESC""" + LIMIT)
                .param("role", role).param("status", status).param("q", q.strip()).param("offset", offset(page)).query(UserRow.class).list());
    }

    @GetMapping("/activity")
    ActivityList activity(@RequestParam(required = false) Stage stage, @RequestParam(required = false) String category,
                          @RequestParam(defaultValue = "0") int page) {
        var rows = Page.of(db.sql(ACTIVITY + """
                SELECT a.request_id, a.booking_id, a.title, c.name AS category, k.first_name || ' ' || k.last_name AS client_name,
                       p.first_name || ' ' || p.last_name AS provider_name, a.created_at, a.quotes_count, a.stage
                FROM activity a JOIN service_categories c ON c.id = a.category_id JOIN users k ON k.id = a.client_id LEFT JOIN users p ON p.id = a.provider_id
                WHERE (cast(:stage AS text) IS NULL OR a.stage = :stage) AND (cast(:category AS text) IS NULL OR c.code = :category)
                ORDER BY a.created_at DESC, a.booking_id DESC""" + LIMIT)
                .param("stage", stage == null ? null : stage.name()).param("category", category).param("offset", offset(page)).query(Activity.class).list());
        var waiting = db.sql(ACTIVITY + "SELECT count(*) FROM activity WHERE stage = 'NO_QUOTE' AND created_at < now() - interval '2 days'")
                .query(Integer.class).single();
        return new ActivityList(rows.items(), rows.more(), waiting);
    }

    @GetMapping("/activity/detail")
    Detail detail(@RequestParam(required = false) Long request, @RequestParam(required = false) Long booking) {
        var info = db.sql("""
                SELECT r.id AS request_id, b.id AS booking_id, coalesce(b.title, r.title) AS title, c.name AS category, r.description,
                       k.first_name || ' ' || k.last_name AS client_name, k.phone AS client_phone,
                       p.first_name || ' ' || p.last_name AS provider_name, p.phone AS provider_phone,
                       coalesce(b.district, r.district) AS district, coalesce(r.city, k.city) AS city, r.budget_min, r.budget_max, r.desired_date,
                       b.scheduled_start, b.started_at, b.completed_at, b.final_amount AS amount, b.cancel_reason, t.payment_method, t.status AS payment_status
                FROM (SELECT cast(:r AS bigint) AS request_id, cast(:b AS bigint) AS booking_id) x
                LEFT JOIN bookings b ON b.id = x.booking_id OR b.request_id = x.request_id
                LEFT JOIN service_requests r ON r.id = coalesce(b.request_id, x.request_id)
                LEFT JOIN service_packages s ON s.id = b.package_id
                JOIN service_categories c ON c.id = coalesce(r.category_id, s.category_id)
                JOIN users k ON k.id = coalesce(b.client_id, r.client_id)
                LEFT JOIN users p ON p.id = b.provider_id
                LEFT JOIN LATERAL (SELECT payment_method, status FROM transactions WHERE booking_id = b.id ORDER BY id DESC LIMIT 1) t ON TRUE""")
                .param("r", request).param("b", booking).query(DetailRow.class).optional()
                .orElseThrow(() -> ApiException.notFound("Demande ou mission introuvable."));
        var fields = new LinkedHashMap<String, String>();
        db.sql("SELECT f.label, v.value FROM request_field_values v JOIN category_fields f ON f.id = v.field_id WHERE v.request_id = :r ORDER BY f.sort_order, f.id")
                .param("r", info.requestId()).query(rs -> { fields.put(rs.getString(1), rs.getString(2)); });
        var quotes = db.sql("""
                SELECT u.first_name || ' ' || u.last_name AS provider_name, q.amount, q.available_at, q.status
                FROM quotes q JOIN users u ON u.id = q.provider_id WHERE q.request_id = :r ORDER BY q.amount, q.id""")
                .param("r", info.requestId()).query(QuoteRow.class).list();
        return new Detail(info, fields, quotes);
    }

    /** Prévient les prestataires de la zone qui n'ont pas répondu, une fois par jour et par demande au plus. */
    @PostMapping("/requests/{id}/reminder")
    @Transactional
    Reminder remind(Principal me, @PathVariable long id) {
        var title = db.sql("SELECT title FROM service_requests WHERE id = :id AND status IN ('PUBLISHED','QUOTED') FOR UPDATE").param("id", id)
                .query(String.class).optional().orElseThrow(() -> ApiException.conflict("Cette demande n'est plus ouverte."));
        if (db.sql("SELECT count(*) FROM audit_logs WHERE action = 'REQUEST_REMINDED' AND entity_type = 'service_requests' AND entity_id = :id AND created_at > now() - interval '1 day'")
                .param("id", id).query(Integer.class).single() > 0) {
            throw ApiException.conflict("Les prestataires ont déjà été relancés aujourd'hui.");
        }
        // Même règle de zone que la liste du prestataire, pour tous les comptes actifs.
        var providers = db.sql("SELECT u.id " + RequestController.VISIBLE.replace("u.id = :me", "u.status = 'ACTIVE'")
                        + " AND r.id = :id AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.request_id = r.id AND q.provider_id = u.id)")
                .param("id", id).query(Long.class).list();
        if (providers.isEmpty()) throw ApiException.conflict("Aucun autre prestataire disponible dans cette zone.");
        providers.forEach(p -> notifier.notify(p, "REQUEST_REMINDER", "Un client attend votre devis", "« " + title + " » est toujours ouverte."));
        db.sql("INSERT INTO audit_logs(user_id, action, entity_type, entity_id, new_values) VALUES (:u, 'REQUEST_REMINDED', 'service_requests', :id, jsonb_build_object('notified', cast(:n AS int)))")
                .param("u", Long.valueOf(me.getName())).param("id", id).param("n", providers.size()).update();
        return new Reminder(providers.size());
    }

    /** Échanges d'une mission, lisibles seulement si un problème y a été signalé. Chaque lecture est journalisée. */
    @GetMapping("/bookings/{id}/messages")
    @Transactional
    List<MessageRow> messages(Principal me, @PathVariable long id) {
        if (db.sql("SELECT count(*) FROM disputes WHERE booking_id = :b").param("b", id).query(Integer.class).single() == 0) {
            throw ApiException.notFound("Aucun problème signalé sur cette mission.");
        }
        db.sql("INSERT INTO audit_logs(user_id, action, entity_type, entity_id) VALUES (:u, 'MESSAGES_VIEWED', 'bookings', :b)")
                .param("u", Long.valueOf(me.getName())).param("b", id).update();
        return db.sql("""
                SELECT m.id, u.first_name || ' ' || u.last_name AS sender_name, m.content, m.image_file_id, m.created_at
                FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.booking_id = :b ORDER BY m.id LIMIT 1000""")
                .param("b", id).query(MessageRow.class).list();
    }

    /** Taux en vigueur, commissions et volume des paiements confirmés ce mois-ci. */
    @GetMapping("/finance")
    Finance finance() {
        return db.sql("""
                SELECT (SELECT cast(value AS numeric) FROM platform_settings WHERE setting_key = 'commission_rate') AS rate,
                       coalesce(sum(commission_amount), 0) AS commissions, coalesce(sum(amount), 0) AS volume
                FROM transactions WHERE status = 'CONFIRMED' AND paid_at >= date_trunc('month', now() AT TIME ZONE 'Africa/Niamey') AT TIME ZONE 'Africa/Niamey'""")
                .query(Finance.class).single();
    }

    @GetMapping("/transactions")
    Page<TransactionRow> transactions(@RequestParam(defaultValue = "0") int page) {
        return Page.of(db.sql("""
                SELECT t.id, b.title, u.first_name || ' ' || u.last_name AS provider_name, t.payment_method, t.amount, t.commission_amount,
                       t.provider_amount, t.status, t.created_at
                FROM transactions t JOIN bookings b ON b.id = t.booking_id JOIN users u ON u.id = t.provider_id ORDER BY t.id DESC""" + LIMIT)
                .param("offset", offset(page)).query(TransactionRow.class).list());
    }

    @GetMapping("/indicators")
    Indicators indicators(@RequestParam(defaultValue = "WEEKS") Period period) {
        var unit = period == Period.YEAR ? "month" : "week";
        var from = db.sql("SELECT " + switch (period) {
            case WEEKS -> "date_trunc('week', " + TODAY + ")::date - 49";
            case MONTH -> "date_trunc('month', " + TODAY + ")::date";
            case YEAR -> "date_trunc('year', " + TODAY + ")::date";
        }).query(LocalDate.class).single();
        var since = " >= cast(:from AS date) AT TIME ZONE 'Africa/Niamey'";
        var figures = db.sql("""
                SELECT (SELECT count(*) FROM provider_profiles p JOIN users u ON u.id = p.user_id
                        WHERE p.verification_status = 'APPROVED' AND p.accepts_new_requests AND u.status = 'ACTIVE') AS active_providers,
                       count(*) AS requests,
                       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM quotes q WHERE q.request_id = r.id)) AS requests_quoted,
                       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM bookings b WHERE b.request_id = r.id)) AS requests_booked,
                       (SELECT round(avg(rating), 1) FROM reviews WHERE created_at%1$s) AS rating,
                       (SELECT count(*) FROM reviews WHERE created_at%1$s) AS reviews
                FROM service_requests r WHERE r.created_at%1$s""".formatted(since)).param("from", from).query(Figures.class).single();
        var points = db.sql("""
                SELECT greatest(s::date, cast(:from AS date)) AS start,
                       (SELECT count(*) FROM bookings b WHERE b.status = 'COMPLETED' AND (b.completed_at AT TIME ZONE 'Africa/Niamey')::date >= greatest(s::date, cast(:from AS date))
                          AND (b.completed_at AT TIME ZONE 'Africa/Niamey') < s + interval '1 %1$s') AS missions
                FROM generate_series(date_trunc('%1$s', cast(:from AS timestamp)), %2$s::timestamp, interval '1 %1$s') s ORDER BY s""".formatted(unit, TODAY))
                .param("from", from).query(Point.class).list();
        var trades = db.sql("""
                SELECT c.name, count(b.id) AS missions, round(avg(v.rating), 1) AS rating,
                       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM disputes d WHERE d.booking_id = b.id)) AS disputes
                FROM service_categories c
                LEFT JOIN (SELECT b.id, coalesce(r.category_id, s.category_id) AS category_id FROM bookings b
                           LEFT JOIN service_requests r ON r.id = b.request_id LEFT JOIN service_packages s ON s.id = b.package_id
                           WHERE b.status = 'COMPLETED' AND b.completed_at%s) b ON b.category_id = c.id
                LEFT JOIN reviews v ON v.booking_id = b.id
                WHERE c.parent_id IS NOT NULL AND (c.is_active OR b.id IS NOT NULL) GROUP BY c.id ORDER BY missions DESC, c.sort_order""".formatted(since))
                .param("from", from).query(TradeFigures.class).list();
        return new Indicators(figures, points, trades);
    }

    private static int offset(int page) {
        if (page < 0 || page > 10_000) throw ApiException.invalid("Page incorrecte.");
        return page * SIZE;
    }
}
