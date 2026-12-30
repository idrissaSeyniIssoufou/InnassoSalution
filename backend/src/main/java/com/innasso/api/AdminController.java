package com.innasso.api;

import com.innasso.api.FileController.Document;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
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

/** Back-office (A01, A02, A05, A06). L'accès est réservé au rôle ADMIN dans SecurityConfig. */
@RestController
@RequestMapping("/api/v1/admin")
@ResponseStatus(HttpStatus.OK)
class AdminController {
    /** missing : pièces qui manquent encore au dossier. */
    record PendingProvider(long id, String firstName, String lastName, String phone, String headline, String bio, Integer experienceYears, String district,
                           String city, String verificationLevel, String categories, OffsetDateTime createdAt, List<String> missing) {}
    private record PendingRow(long id, String firstName, String lastName, String phone, String headline, String bio, Integer experienceYears, String district,
                              String city, String verificationLevel, String categories, OffsetDateTime createdAt) {}
    record PendingPayment(long id, String reference, long amount, String title, String clientName, String clientPhone, OffsetDateTime createdAt) {}
    record PendingWithdrawal(long id, long amount, String mobileMoneyPhone, String providerName, long balance, OffsetDateTime requestedAt) {}
    record OpenDispute(long id, long bookingId, String title, String reason, String description, String openedBy, OffsetDateTime openedAt, String status,
                       String clientName, String clientPhone, String providerName, String providerPhone, long amount, String bookingStatus,
                       String paymentMethod, String paymentStatus, int photosCount) {}

    /** reason est obligatoire en cas de refus ou de suspension. */
    record Decision(@NotNull Boolean approved, @Size(max = 500) String reason) {}
    record Resolution(@NotBlank @Size(max = 4000) String resolution) {}
    record Rate(@NotNull @DecimalMin("0") @DecimalMax("100") @Digits(integer = 3, fraction = 2) BigDecimal rate) {}
    private record PaymentRow(long id, long bookingId, long clientId, long providerId, long amount) {}
    private record DisputeRow(long clientId, long providerId, String title) {}

    private final JdbcClient db;
    private final Notifier notifier;

    AdminController(JdbcClient db, Notifier notifier) {
        this.db = db;
        this.notifier = notifier;
    }

    @GetMapping("/providers/pending")
    List<PendingProvider> pendingProviders() {
        return db.sql("""
                SELECT u.id, u.first_name, u.last_name, u.phone, p.headline, p.bio, p.experience_years, u.district, u.city, p.verification_level, p.created_at,
                       (SELECT string_agg(c.name, ', ' ORDER BY c.name) FROM provider_categories pc JOIN service_categories c ON c.id = pc.category_id
                        WHERE pc.provider_id = u.id) AS categories
                FROM provider_profiles p JOIN users u ON u.id = p.user_id WHERE p.verification_status = 'PENDING' ORDER BY p.id LIMIT 100""")
                .query(PendingRow.class).list().stream()
                .map(p -> new PendingProvider(p.id(), p.firstName(), p.lastName(), p.phone(), p.headline(), p.bio(), p.experienceYears(), p.district(), p.city(),
                        p.verificationLevel(), p.categories(), p.createdAt(), missingDocuments(p.id())))
                .toList();
    }

    @GetMapping("/providers/{id}/documents")
    List<Document> documents(@PathVariable long id) {
        return db.sql(FileController.DOCUMENTS).param("p", id).query(Document.class).list();
    }

    /** Approuver ou refuser le dossier tranche aussi les documents en attente. */
    @PostMapping("/providers/{id}/verification")
    @Transactional
    void verify(Principal me, @PathVariable long id, @Valid @RequestBody Decision d) {
        requireReason(d);
        if (db.sql("UPDATE provider_profiles SET verification_status = :s, rejection_reason = :r, updated_at = now() WHERE user_id = :id AND verification_status = 'PENDING'")
                .param("s", d.approved() ? "APPROVED" : "REJECTED").param("r", d.approved() ? null : d.reason()).param("id", id).update() == 0) {
            throw ApiException.conflict("Ce dossier n'est plus en attente.");
        }
        var missing = d.approved() ? missingDocuments(id) : List.<String>of();
        if (!missing.isEmpty()) throw ApiException.conflict("Dossier incomplet : " + String.join(", ", missing) + ".");
        db.sql("""
                UPDATE provider_documents SET status = :s, rejection_reason = :r, reviewed_by = :me, reviewed_at = now()
                WHERE provider_id = :id AND status = 'PENDING'""")
                .param("s", d.approved() ? "APPROVED" : "REJECTED").param("r", d.approved() ? null : d.reason())
                .param("me", Long.valueOf(me.getName())).param("id", id).update();
        audit(me, d.approved() ? "PROVIDER_APPROVED" : "PROVIDER_REJECTED", "users", id, d.reason());
        notifier.notify(id, "VERIFICATION", d.approved() ? "Profil validé" : "Dossier à corriger",
                d.approved() ? "Vous recevez maintenant les demandes de votre zone." : d.reason());
    }

    /** approved = true réactive le compte, false le suspend. */
    @PostMapping("/users/{id}/status")
    @Transactional
    void userStatus(Principal me, @PathVariable long id, @Valid @RequestBody Decision d) {
        requireReason(d);
        if (id == Long.parseLong(me.getName())) throw ApiException.conflict("Vous ne pouvez pas suspendre votre propre compte.");
        if (db.sql("UPDATE users SET status = :s, updated_at = now() WHERE id = :id").param("s", d.approved() ? "ACTIVE" : "SUSPENDED").param("id", id).update() == 0) {
            throw ApiException.notFound("Compte introuvable.");
        }
        audit(me, d.approved() ? "USER_REACTIVATED" : "USER_SUSPENDED", "users", id, d.reason());
    }

    @GetMapping("/payments/pending")
    List<PendingPayment> pendingPayments() {
        return db.sql("""
                SELECT t.id, t.reference, t.amount, b.title, u.first_name || ' ' || u.last_name AS client_name, u.phone AS client_phone, t.created_at
                FROM transactions t JOIN bookings b ON b.id = t.booking_id JOIN users u ON u.id = t.client_id
                WHERE t.status = 'PENDING' AND t.payment_method = 'MOBILE_MONEY' ORDER BY t.id LIMIT 100""").query(PendingPayment.class).list();
    }

    /** Confirmation à la main d'un paiement mobile money, en attendant le branchement de l'agrégateur. */
    @PostMapping("/payments/{id}/confirmation")
    @Transactional
    void confirmPayment(Principal me, @PathVariable long id, @Valid @RequestBody Decision d) {
        requireReason(d);
        var bookingId = db.sql("SELECT booking_id FROM transactions WHERE id = :id").param("id", id).query(Long.class).optional()
                .orElseThrow(() -> ApiException.notFound("Paiement introuvable."));
        // Même ordre de verrou que le reste de l'API : la mission d'abord, le paiement ensuite.
        db.sql("SELECT id FROM bookings WHERE id = :b FOR UPDATE").param("b", bookingId).query(Long.class).single();
        if (d.approved()) PaymentController.requireNoDispute(db, bookingId);
        var t = db.sql("""
                UPDATE transactions SET status = :s, paid_at = CASE WHEN :s = 'CONFIRMED' THEN now() END
                WHERE id = :id AND status = 'PENDING' AND payment_method = 'MOBILE_MONEY'
                RETURNING id, booking_id, client_id, provider_id, amount""")
                .param("s", d.approved() ? "CONFIRMED" : "FAILED").param("id", id).query(PaymentRow.class).optional()
                .orElseThrow(() -> ApiException.conflict("Ce paiement n'est plus en attente."));
        audit(me, d.approved() ? "PAYMENT_CONFIRMED" : "PAYMENT_FAILED", "transactions", id, d.reason());
        if (d.approved()) {
            notifier.notify(t.clientId(), "PAYMENT_CONFIRMED", "Paiement confirmé", "Votre paiement de " + t.amount() + " FCFA est confirmé.");
            notifier.notify(t.providerId(), "PAYMENT_CONFIRMED", "Paiement reçu", "Un paiement de " + t.amount() + " FCFA est confirmé.");
        } else {
            notifier.notify(t.clientId(), "PAYMENT_FAILED", "Paiement échoué", d.reason());
        }
    }

    @GetMapping("/withdrawals/pending")
    List<PendingWithdrawal> pendingWithdrawals() {
        return db.sql("""
                SELECT r.id, r.amount, r.mobile_money_phone, u.first_name || ' ' || u.last_name AS provider_name, w.balance, r.requested_at
                FROM withdrawals r JOIN wallets w ON w.id = r.wallet_id JOIN users u ON u.id = w.provider_id
                WHERE r.status = 'REQUESTED' ORDER BY r.id LIMIT 100""").query(PendingWithdrawal.class).list();
    }

    @PostMapping("/withdrawals/{id}/processing")
    @Transactional
    void processWithdrawal(Principal me, @PathVariable long id, @Valid @RequestBody Decision d) {
        requireReason(d);
        var provider = db.sql("""
                UPDATE withdrawals r SET status = :s, processed_at = now(), processed_by = :me FROM wallets w
                WHERE r.id = :id AND r.status = 'REQUESTED' AND w.id = r.wallet_id RETURNING w.provider_id""")
                .param("s", d.approved() ? "PROCESSED" : "REJECTED").param("me", Long.valueOf(me.getName())).param("id", id)
                .query(Long.class).optional().orElseThrow(() -> ApiException.conflict("Ce retrait est déjà traité."));
        notifier.notify(provider, "WITHDRAWAL", d.approved() ? "Retrait envoyé" : "Retrait refusé",
                d.approved() ? "Votre argent est envoyé sur votre compte mobile money." : d.reason());
    }

    @GetMapping("/disputes/open")
    List<OpenDispute> openDisputes() {
        return db.sql("""
                SELECT d.id, d.booking_id, b.title, d.reason, d.description, u.first_name || ' ' || u.last_name AS opened_by, d.opened_at, d.status,
                       k.first_name || ' ' || k.last_name AS client_name, k.phone AS client_phone,
                       p.first_name || ' ' || p.last_name AS provider_name, p.phone AS provider_phone, b.final_amount AS amount, b.status AS booking_status,
                       t.payment_method, t.status AS payment_status, (SELECT count(*) FROM dispute_attachments a WHERE a.dispute_id = d.id) AS photos_count
                FROM disputes d JOIN bookings b ON b.id = d.booking_id JOIN users u ON u.id = d.opened_by
                JOIN users k ON k.id = b.client_id JOIN users p ON p.id = b.provider_id
                LEFT JOIN LATERAL (SELECT payment_method, status FROM transactions WHERE booking_id = b.id ORDER BY id DESC LIMIT 1) t ON TRUE
                WHERE d.status IN ('OPEN','UNDER_REVIEW') ORDER BY d.id LIMIT 100""").query(OpenDispute.class).list();
    }

    @GetMapping("/disputes/{id}/photos")
    List<UUID> disputePhotos(@PathVariable long id) {
        return db.sql("SELECT file_id FROM dispute_attachments WHERE dispute_id = :id ORDER BY id").param("id", id).query(UUID.class).list();
    }

    /** Un administrateur prend le litige en charge. */
    @PostMapping("/disputes/{id}/review")
    @Transactional
    void review(Principal me, @PathVariable long id) {
        if (db.sql("UPDATE disputes SET status = 'UNDER_REVIEW', handled_by = :me WHERE id = :id AND status = 'OPEN'")
                .param("me", Long.valueOf(me.getName())).param("id", id).update() == 0) {
            throw ApiException.conflict("Ce litige est déjà pris en charge.");
        }
        audit(me, "DISPUTE_UNDER_REVIEW", "disputes", id, null);
    }

    @PostMapping("/disputes/{id}/resolution")
    @Transactional
    void resolve(Principal me, @PathVariable long id, @Valid @RequestBody Resolution r) {
        var b = db.sql("""
                UPDATE disputes d SET status = 'RESOLVED', resolution = :r, handled_by = :me, closed_at = now() FROM bookings b
                WHERE d.id = :id AND d.status IN ('OPEN','UNDER_REVIEW') AND b.id = d.booking_id RETURNING b.client_id, b.provider_id, b.title""")
                .param("r", r.resolution()).param("me", Long.valueOf(me.getName())).param("id", id).query(DisputeRow.class).optional()
                .orElseThrow(() -> ApiException.conflict("Ce litige est déjà clos."));
        audit(me, "DISPUTE_RESOLVED", "disputes", id, r.resolution());
        for (var user : List.of(b.clientId(), b.providerId())) {
            notifier.notify(user, "DISPUTE_RESOLVED", "Problème réglé", "« " + b.title() + " » : " + r.resolution());
        }
    }

    /** S'applique aux prochains paiements ; ceux déjà enregistrés gardent leur taux. */
    @PutMapping("/settings/commission-rate")
    @Transactional
    void commissionRate(Principal me, @Valid @RequestBody Rate r) {
        db.sql("UPDATE platform_settings SET value = :v, updated_by = :me, updated_at = now() WHERE setting_key = 'commission_rate'")
                .param("v", r.rate().toPlainString()).param("me", Long.valueOf(me.getName())).update();
        audit(me, "COMMISSION_RATE_CHANGED", "platform_settings", null, r.rate().toPlainString());
    }

    /** Pièces exigées par niveau (cahier des charges, 6.3), cumulées si les métiers relèvent de plusieurs niveaux. */
    private List<String> missingDocuments(long provider) {
        var levels = db.sql("SELECT DISTINCT c.verification_level FROM provider_categories pc JOIN service_categories c ON c.id = pc.category_id WHERE pc.provider_id = :p")
                .param("p", provider).query(String.class).list();
        var given = db.sql("SELECT DISTINCT document_type FROM provider_documents WHERE provider_id = :p AND status <> 'REJECTED'")
                .param("p", provider).query(String.class).list();
        var missing = new java.util.ArrayList<String>();
        if (!given.contains("ID_CARD")) missing.add("pièce d'identité");
        if (levels.contains("ENHANCED")) {
            if (!given.contains("PROOF_OF_ADDRESS")) missing.add("justificatif de domicile");
            if (!given.contains("REFERENCE")) missing.add("référence");
        }
        if (levels.contains("PROFESSIONAL") && !given.contains("DIPLOMA") && !given.contains("CERTIFICATE")) missing.add("diplôme ou attestation");
        return missing;
    }

    private static void requireReason(Decision d) {
        if (!d.approved() && (d.reason() == null || d.reason().isBlank())) throw ApiException.invalid("Indiquez le motif.");
    }

    private void audit(Principal me, String action, String entity, Long entityId, String detail) {
        db.sql("INSERT INTO audit_logs(user_id, action, entity_type, entity_id, new_values) VALUES (:u, :a, :t, :id, jsonb_build_object('detail', cast(:d AS text)))")
                .param("u", Long.valueOf(me.getName())).param("a", action).param("t", entity).param("id", entityId).param("d", detail).update();
    }
}
