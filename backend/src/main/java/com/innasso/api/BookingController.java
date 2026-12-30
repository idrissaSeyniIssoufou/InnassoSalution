package com.innasso.api;

import com.innasso.api.RequestController.Created;
import com.innasso.api.RequestController.ServiceMode;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Future;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.security.Principal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Missions : réservation directe, suivi, messages, avis et litiges (C06, C07, C08, C10, C11, P07, P08). */
@RestController
@RequestMapping("/api/v1/bookings")
class BookingController {
    record BookingCreate(@NotNull Long packageId, @NotNull @Future OffsetDateTime start, @NotNull ServiceMode serviceMode,
                         @Size(max = 300) String address, @Size(max = 100) String district) {}
    record BookingView(long id, Long requestId, String title, long clientId, String clientName, long providerId, String providerName,
                       String serviceMode, String address, String district, OffsetDateTime scheduledStart, OffsetDateTime scheduledEnd,
                       long finalAmount, String status, OffsetDateTime startedAt, OffsetDateTime completedAt,
                       String paymentStatus, String paymentMethod, boolean disputed, boolean reviewed) {}
    record Reason(@NotBlank @Size(max = 500) String reason) {}
    record MessageCreate(@NotBlank @Size(max = 2000) String content) {}
    record MessageView(long id, long senderId, String content, UUID imageFileId, OffsetDateTime createdAt, boolean isRead) {}
    record ReviewCreate(@NotNull @Min(1) @Max(5) Integer rating, @Size(max = 2000) String comment) {}
    record DisputeCreate(@NotBlank @Size(max = 100) String reason, @Size(max = 4000) String description) {}

    record Row(long id, Long requestId, long clientId, long providerId, String title, String status, long finalAmount) {
        long other(long me) { return me == clientId ? providerId : clientId; }
    }
    private record Pack(long id, long providerId, String name, long price, int durationMinutes) {}

    private static final String VIEW = """
            SELECT b.id, b.request_id, b.title, b.client_id, c.first_name || ' ' || c.last_name AS client_name,
                   b.provider_id, p.first_name || ' ' || p.last_name AS provider_name, b.service_mode,
                   CASE WHEN b.service_mode = 'AT_WORKSHOP' THEN p.address ELSE b.address END AS address,
                   CASE WHEN b.service_mode = 'AT_WORKSHOP' THEN p.district ELSE b.district END AS district,
                   b.scheduled_start, b.scheduled_end, b.final_amount, b.status, b.started_at, b.completed_at,
                   t.status AS payment_status, t.payment_method,
                   EXISTS (SELECT 1 FROM disputes d WHERE d.booking_id = b.id AND d.status IN ('OPEN','UNDER_REVIEW')) AS disputed,
                   EXISTS (SELECT 1 FROM reviews r WHERE r.booking_id = b.id) AS reviewed
            FROM bookings b JOIN users c ON c.id = b.client_id JOIN users p ON p.id = b.provider_id
            LEFT JOIN transactions t ON t.booking_id = b.id AND t.status IN ('PENDING','CONFIRMED')
            WHERE :me IN (b.client_id, b.provider_id)
            """;

    private final JdbcClient db;
    private final Notifier notifier;
    private final InnassoProperties props;

    BookingController(JdbcClient db, Notifier notifier, InnassoProperties props) {
        this.db = db;
        this.notifier = notifier;
        this.props = props;
    }

    /** Réservation directe d'un forfait. Le prix vient de la base, jamais de l'application. */
    @PostMapping
    @PreAuthorize("hasRole('CLIENT')")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Created book(Principal me, @Valid @RequestBody BookingCreate b) {
        var pack = db.sql("""
                SELECT s.id, s.provider_id, s.name, s.price, s.duration_minutes
                FROM service_packages s JOIN users u ON u.id = s.provider_id JOIN provider_profiles p ON p.user_id = u.id
                WHERE s.id = :id AND s.is_active AND u.status = 'ACTIVE' AND p.verification_status = 'APPROVED' AND p.accepts_new_requests""")
                .param("id", b.packageId()).query(Pack.class).optional().orElseThrow(() -> ApiException.notFound("Ce forfait n'est plus proposé."));
        if (b.serviceMode() == ServiceMode.AT_HOME && (b.address() == null || b.address().isBlank())) {
            throw ApiException.invalid("Indiquez l'adresse où venir.");
        }
        var end = b.start().plusMinutes(pack.durationMinutes());
        var from = b.start().atZoneSameInstant(props.zone());
        var to = end.atZoneSameInstant(props.zone());
        var open = from.toLocalDate().equals(to.toLocalDate()) && db.sql("""
                SELECT count(*) FROM provider_availability
                WHERE provider_id = :p AND is_available AND weekday = :d AND start_time <= :s AND end_time >= :e""")
                .param("p", pack.providerId()).param("d", from.getDayOfWeek().getValue())
                .param("s", from.toLocalTime()).param("e", to.toLocalTime()).query(Integer.class).single() > 0;
        if (!open) throw ApiException.conflict("Le prestataire ne travaille pas à cette heure.");
        var id = db.sql("""
                INSERT INTO bookings(package_id, client_id, provider_id, title, service_mode, address, district, scheduled_start, scheduled_end, final_amount)
                VALUES (:pack, :me, :p, :title, :mode, :address, :district, :start, :end, :amount)
                ON CONFLICT ON CONSTRAINT ex_bookings_overlap DO NOTHING RETURNING id""")
                .param("pack", pack.id()).param("me", Long.valueOf(me.getName())).param("p", pack.providerId()).param("title", pack.name())
                .param("mode", b.serviceMode().name()).param("address", b.address()).param("district", b.district())
                .param("start", b.start()).param("end", end).param("amount", pack.price()).query(Long.class).optional()
                .orElseThrow(() -> ApiException.conflict("Ce créneau vient d'être pris. Choisissez une autre heure."));
        notifier.notify(pack.providerId(), "BOOKING_CREATED", "Nouvelle réservation", "« " + pack.name() + " » a été réservé.");
        return new Created(id);
    }

    @GetMapping
    List<BookingView> list(Principal me) {
        return db.sql(VIEW + " ORDER BY b.id DESC LIMIT 100").param("me", id(me)).query(BookingView.class).list();
    }

    @GetMapping("/{id}")
    BookingView get(Principal me, @PathVariable long id) {
        return db.sql(VIEW + " AND b.id = :id").param("me", id(me)).param("id", id).query(BookingView.class).optional()
                .orElseThrow(() -> ApiException.notFound("Mission introuvable."));
    }

    @PostMapping("/{id}/start")
    @PreAuthorize("hasRole('PROVIDER')")
    @Transactional
    BookingView start(Principal me, @PathVariable long id) {
        var b = lock(me, id);
        if (!b.status().equals("SCHEDULED")) throw ApiException.conflict("Cette mission ne peut pas démarrer.");
        db.sql("UPDATE bookings SET status = 'IN_PROGRESS', started_at = now(), updated_at = now() WHERE id = :id").param("id", id).update();
        notifier.notify(b.clientId(), "BOOKING_STARTED", "Travail commencé", "« " + b.title() + " » a commencé.");
        return get(me, id);
    }

    /** Le prestataire ou le client peut déclarer le travail terminé. */
    @PostMapping("/{id}/complete")
    @Transactional
    BookingView complete(Principal me, @PathVariable long id) {
        var b = lock(me, id);
        if (!b.status().equals("IN_PROGRESS")) throw ApiException.conflict("Cette mission n'est pas en cours.");
        db.sql("UPDATE bookings SET status = 'COMPLETED', completed_at = now(), updated_at = now() WHERE id = :id").param("id", id).update();
        if (b.requestId() != null) {
            db.sql("UPDATE service_requests SET status = 'COMPLETED', updated_at = now() WHERE id = :r").param("r", b.requestId()).update();
        }
        notifier.notify(b.other(id(me)), "BOOKING_COMPLETED", "Travail terminé", "« " + b.title() + " » est terminé.");
        return get(me, id);
    }

    @PostMapping("/{id}/cancel")
    @Transactional
    BookingView cancel(Principal me, @PathVariable long id, @Valid @RequestBody Reason body) {
        var b = lock(me, id);
        if (!b.status().equals("SCHEDULED")) throw ApiException.conflict("Cette mission a déjà commencé ou est close.");
        db.sql("UPDATE bookings SET status = 'CANCELLED', cancel_reason = :why, updated_at = now() WHERE id = :id")
                .param("why", body.reason()).param("id", id).update();
        if (b.requestId() != null) {
            db.sql("UPDATE service_requests SET status = 'CANCELLED', updated_at = now() WHERE id = :r").param("r", b.requestId()).update();
        }
        notifier.notify(b.other(id(me)), "BOOKING_CANCELLED", "Mission annulée", "« " + b.title() + " » est annulée : " + body.reason());
        return get(me, id);
    }

    @GetMapping("/{id}/messages")
    @Transactional
    List<MessageView> messages(Principal me, @PathVariable long id, @RequestParam(defaultValue = "0") long after) {
        get(me, id);
        var list = db.sql("""
                SELECT * FROM (SELECT id, sender_id, content, image_file_id, created_at, is_read FROM messages
                               WHERE booking_id = :b AND id > :after ORDER BY id DESC LIMIT 200) m ORDER BY id""")
                .param("b", id).param("after", after).query(MessageView.class).list();
        db.sql("UPDATE messages SET is_read = TRUE WHERE booking_id = :b AND recipient_id = :me AND NOT is_read")
                .param("b", id).param("me", id(me)).update();
        return list;
    }

    @PostMapping("/{id}/messages")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Created send(Principal me, @PathVariable long id, @Valid @RequestBody MessageCreate m) {
        var b = lock(me, id);
        var messageId = db.sql("INSERT INTO messages(sender_id, recipient_id, booking_id, content) VALUES (:me, :to, :b, :c) RETURNING id")
                .param("me", id(me)).param("to", b.other(id(me))).param("b", id).param("c", m.content().strip()).query(Long.class).single();
        notifier.notify(b.other(id(me)), "MESSAGE", "Nouveau message", "Au sujet de « " + b.title() + " ».");
        return new Created(messageId);
    }

    @PostMapping("/{id}/review")
    @PreAuthorize("hasRole('CLIENT')")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    void review(Principal me, @PathVariable long id, @Valid @RequestBody ReviewCreate r) {
        var b = lock(me, id);
        if (!b.status().equals("COMPLETED")) throw ApiException.conflict("Vous pourrez donner votre avis une fois le travail terminé.");
        if (db.sql("INSERT INTO reviews(booking_id, client_id, provider_id, rating, comment) VALUES (:b, :c, :p, :r, :t) ON CONFLICT (booking_id) DO NOTHING")
                .param("b", id).param("c", b.clientId()).param("p", b.providerId()).param("r", r.rating()).param("t", r.comment()).update() == 0) {
            throw ApiException.conflict("Vous avez déjà donné votre avis.");
        }
        // Verrou du profil avant le calcul, pour que deux avis simultanés soient tous deux comptés.
        db.sql("SELECT id FROM provider_profiles WHERE user_id = :p FOR UPDATE").param("p", b.providerId()).query(Long.class).single();
        db.sql("""
                UPDATE provider_profiles SET average_rating = s.avg, reviews_count = s.n
                FROM (SELECT coalesce(round(avg(rating), 2), 0) AS avg, count(*) AS n FROM reviews WHERE provider_id = :p AND is_visible) s
                WHERE user_id = :p""").param("p", b.providerId()).update();
        notifier.notify(b.providerId(), "REVIEW", "Nouvel avis", "Vous avez reçu la note de " + r.rating() + " sur 5.");
    }

    @PostMapping("/{id}/disputes")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Created dispute(Principal me, @PathVariable long id, @Valid @RequestBody DisputeCreate d) {
        var b = lock(me, id);
        if (b.status().equals("CANCELLED")) throw ApiException.conflict("Cette mission est annulée.");
        var disputeId = db.sql("""
                INSERT INTO disputes(booking_id, opened_by, reason, description) VALUES (:b, :me, :r, :d)
                ON CONFLICT (booking_id) WHERE status IN ('OPEN','UNDER_REVIEW') DO NOTHING RETURNING id""")
                .param("b", id).param("me", id(me)).param("r", d.reason()).param("d", d.description()).query(Long.class).optional()
                .orElseThrow(() -> ApiException.conflict("Un signalement est déjà en cours pour cette mission."));
        notifier.notify(b.other(id(me)), "DISPUTE", "Problème signalé", "Un problème est signalé sur « " + b.title() + " ». Notre équipe vous contactera.");
        return new Created(disputeId);
    }

    private Row lock(Principal me, long id) {
        return lock(db, id(me), id);
    }

    /** Verrouille la mission, à condition que l'utilisateur en soit le client ou le prestataire. */
    static Row lock(JdbcClient db, long me, long id) {
        return db.sql("""
                SELECT id, request_id, client_id, provider_id, title, status, final_amount FROM bookings
                WHERE id = :id AND :me IN (client_id, provider_id) FOR UPDATE""")
                .param("id", id).param("me", me).query(Row.class).optional().orElseThrow(() -> ApiException.notFound("Mission introuvable."));
    }

    private static long id(Principal me) { return Long.parseLong(me.getName()); }
}
