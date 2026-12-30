package com.innasso.api;

import com.innasso.api.RequestController.Created;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import java.math.BigDecimal;
import java.math.RoundingMode;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Paiement d'une mission et portefeuille du prestataire (C09, P09). Les soldes sont tenus par les déclencheurs de la base. */
@RestController
@RequestMapping("/api/v1")
class PaymentController {
    enum Method { MOBILE_MONEY, CASH }

    record PaymentCreate(@NotNull Method method) {}
    record PaymentView(long id, String reference, long amount, String paymentMethod, String status) {}
    record CashReceipt(@NotNull Boolean received) {}
    record Wallet(long balance, long commissionDue, List<Operation> operations) {}
    record Operation(String kind, String label, OffsetDateTime date, String method, String status, long amount, long commission, long net) {}
    private record WalletRow(long id, long balance, long commissionDue) {}
    record WithdrawalCreate(@NotNull @Positive @Max(999_999_999) Long amount) {}

    private final JdbcClient db;
    private final Notifier notifier;

    PaymentController(JdbcClient db, Notifier notifier) {
        this.db = db;
        this.notifier = notifier;
    }

    /**
     * Le client choisit son moyen de paiement. Le paiement reste en attente jusqu'à sa confirmation :
     * par le prestataire pour les espèces, par l'équipe (puis par l'agrégateur) pour le mobile money.
     */
    @PostMapping("/bookings/{id}/payment")
    @PreAuthorize("hasRole('CLIENT')")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    PaymentView pay(Principal me, @PathVariable long id, @Valid @RequestBody PaymentCreate p) {
        var b = BookingController.lock(db, Long.parseLong(me.getName()), id);
        if (!b.status().equals("COMPLETED")) throw ApiException.conflict("Vous payez une fois le travail terminé.");
        if (p.method() == Method.MOBILE_MONEY) requireNoDispute(db, id);
        // Des espèces pas encore confirmées peuvent être remplacées ; un paiement mobile money en cours, non.
        db.sql("UPDATE transactions SET status = 'FAILED' WHERE booking_id = :b AND status = 'PENDING' AND payment_method = 'CASH'").param("b", id).update();
        if (db.sql("SELECT count(*) FROM transactions WHERE booking_id = :b AND status IN ('PENDING','CONFIRMED')").param("b", id).query(Integer.class).single() > 0) {
            throw ApiException.conflict("Un paiement est déjà enregistré pour cette mission.");
        }
        var rate = new BigDecimal(db.sql("SELECT value FROM platform_settings WHERE setting_key = 'commission_rate'").query(String.class).single());
        var commission = commission(b.finalAmount(), rate);
        var payment = db.sql("""
                INSERT INTO transactions(booking_id, client_id, provider_id, amount, commission_rate, commission_amount, provider_amount, payment_method, reference)
                VALUES (:b, :c, :p, :amount, :rate, :commission, :net, :method, :ref)
                RETURNING id, reference, amount, payment_method, status""")
                .param("b", id).param("c", b.clientId()).param("p", b.providerId()).param("amount", b.finalAmount()).param("rate", rate)
                .param("commission", commission).param("net", b.finalAmount() - commission).param("method", p.method().name())
                .param("ref", "INN-" + UUID.randomUUID()).query(PaymentView.class).single();
        if (p.method() == Method.CASH) {
            notifier.notify(b.providerId(), "CASH_TO_CONFIRM", "Espèces à confirmer", "Avez-vous reçu " + b.finalAmount() + " FCFA pour « " + b.title() + " » ?");
        }
        return payment;
    }

    @PostMapping("/bookings/{id}/payment/cash-receipt")
    @PreAuthorize("hasRole('PROVIDER')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void confirmCash(Principal me, @PathVariable long id, @Valid @RequestBody CashReceipt r) {
        var b = BookingController.lock(db, Long.parseLong(me.getName()), id);
        var status = r.received() ? "CONFIRMED" : "FAILED";
        if (db.sql("""
                UPDATE transactions SET status = :s, paid_at = CASE WHEN :s = 'CONFIRMED' THEN now() END
                WHERE booking_id = :b AND status = 'PENDING' AND payment_method = 'CASH'""").param("s", status).param("b", id).update() == 0) {
            throw ApiException.conflict("Aucun paiement en espèces à confirmer.");
        }
        notifier.notify(b.clientId(), "PAYMENT_" + status, r.received() ? "Paiement confirmé" : "Paiement non reçu",
                r.received() ? "Votre paiement de " + b.finalAmount() + " FCFA est confirmé."
                        : "Le prestataire indique ne pas avoir reçu les espèces.");
    }

    @GetMapping("/me/provider/wallet")
    Wallet wallet(Principal me) {
        var id = Long.valueOf(me.getName());
        var w = db.sql("SELECT id, balance, commission_due FROM wallets WHERE provider_id = :id").param("id", id).query(WalletRow.class).optional()
                .orElseThrow(() -> ApiException.notFound("Créez d'abord votre profil."));
        var operations = db.sql("""
                SELECT * FROM (
                  SELECT 'PAYMENT' AS kind, b.title AS label, coalesce(t.paid_at, t.created_at) AS date, t.payment_method AS method, t.status,
                         t.amount, t.commission_amount AS commission, t.provider_amount AS net
                  FROM transactions t JOIN bookings b ON b.id = t.booking_id WHERE t.provider_id = :id AND t.status <> 'FAILED'
                  UNION ALL
                  SELECT 'WITHDRAWAL', 'Retrait', requested_at, 'MOBILE_MONEY', status, amount, 0, -amount FROM withdrawals WHERE wallet_id = :w
                ) o ORDER BY date DESC LIMIT 50""").param("id", id).param("w", w.id()).query(Operation.class).list();
        return new Wallet(w.balance(), w.commissionDue(), operations);
    }

    /** Le retrait part toujours vers le numéro vérifié du compte. */
    @PostMapping("/me/provider/withdrawals")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Created withdraw(Principal me, @Valid @RequestBody WithdrawalCreate r) {
        var w = db.sql("SELECT id, balance, commission_due FROM wallets WHERE provider_id = :id FOR UPDATE")
                .param("id", Long.valueOf(me.getName())).query(WalletRow.class).optional()
                .orElseThrow(() -> ApiException.notFound("Créez d'abord votre profil."));
        if (r.amount() > w.balance()) throw ApiException.conflict("Votre solde est de " + w.balance() + " FCFA.");
        return new Created(db.sql("""
                INSERT INTO withdrawals(wallet_id, amount, mobile_money_phone)
                SELECT :w, :a, phone FROM users WHERE id = :me RETURNING id""")
                .param("w", w.id()).param("a", r.amount()).param("me", Long.valueOf(me.getName())).query(Long.class).single());
    }

    /** Commission arrondie au franc : le FCFA n'a pas de centimes. */
    static long commission(long amount, BigDecimal rate) {
        return BigDecimal.valueOf(amount).multiply(rate).divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP).longValueExact();
    }

    static void requireNoDispute(JdbcClient db, long bookingId) {
        if (db.sql("SELECT count(*) FROM disputes WHERE booking_id = :b AND status IN ('OPEN','UNDER_REVIEW')")
                .param("b", bookingId).query(Integer.class).single() > 0) {
            throw ApiException.conflict("Le paiement est suspendu tant que le problème signalé n'est pas réglé.");
        }
    }
}
