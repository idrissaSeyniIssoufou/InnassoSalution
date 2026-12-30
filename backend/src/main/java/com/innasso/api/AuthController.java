package com.innasso.api;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.Principal;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Connexion par numéro de téléphone et code SMS (C01). Un même écran sert à s'inscrire et à se connecter. */
@RestController
@RequestMapping("/api/v1")
class AuthController implements ApplicationRunner {
    private static final String PHONE = "\\+[1-9][0-9 ]{7,18}";
    private static final int MAX_ATTEMPTS = 5;

    enum SignupRole { CLIENT, PROVIDER }

    record CodeRequest(@NotBlank @Pattern(regexp = PHONE, message = "Numéro attendu avec l'indicatif, par exemple +227 90 00 00 01") String phone) {}

    /** firstName, lastName et role ne servent qu'à la première connexion. */
    record VerifyRequest(@NotBlank @Pattern(regexp = PHONE) String phone,
                         @NotBlank @Pattern(regexp = "[0-9]{6}", message = "Le code a 6 chiffres") String code,
                         @Size(max = 100) String firstName, @Size(max = 100) String lastName, SignupRole role) {}

    record Session(String token, User user) {}

    record User(long id, String phone, String email, String firstName, String lastName, String role,
                String address, String district, String city, Double latitude, Double longitude, UUID avatarFileId) {}

    record UserUpdate(@NotBlank @Size(max = 100) String firstName, @NotBlank @Size(max = 100) String lastName,
                      @Email @Size(max = 150) String email, @Size(max = 300) String address,
                      @Size(max = 100) String district, @Size(max = 100) String city,
                      @DecimalMin("-90") @DecimalMax("90") Double latitude,
                      @DecimalMin("-180") @DecimalMax("180") Double longitude) {}

    private record Attempt(long id, String codeHash, int attempts) {}

    private final JdbcClient db;
    private final SmsSender sms;
    private final JwtEncoder jwt;
    private final InnassoProperties props;
    private final TransactionTemplate tx;
    private final SecureRandom random = new SecureRandom();

    AuthController(JdbcClient db, SmsSender sms, JwtEncoder jwt, InnassoProperties props, TransactionTemplate tx) {
        this.db = db;
        this.sms = sms;
        this.jwt = jwt;
        this.props = props;
        this.tx = tx;
    }

    @PostMapping("/auth/code")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void sendCode(@Valid @RequestBody CodeRequest body) {
        var phone = normalize(body.phone());
        var code = "%06d".formatted(random.nextInt(1_000_000));
        tx.executeWithoutResult(t -> {
            // Verrou par numéro, pour que des appels simultanés ne contournent pas la limite d'envoi.
            db.sql("SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(:p))) l").param("p", phone).query(Integer.class).single();
            var recent = db.sql("SELECT count(*) FROM login_codes WHERE phone = :p AND created_at > now() - interval '15 minutes'")
                    .param("p", phone).query(Integer.class).single();
            if (recent >= 3) throw ApiException.tooMany("Trop de codes demandés. Réessayez dans 15 minutes.");
            // Un nouveau code annule les précédents.
            db.sql("UPDATE login_codes SET expires_at = now() WHERE phone = :p AND used_at IS NULL AND expires_at > now()").param("p", phone).update();
            db.sql("INSERT INTO login_codes(phone, code_hash, expires_at) VALUES (:p, :h, now() + interval '5 minutes')")
                    .param("p", phone).param("h", hash(phone, code)).update();
        });
        sms.send(phone, "InnassoSolution : votre code est " + code + ". Ne le donnez à personne.");
    }

    @PostMapping("/auth/verify")
    Session verify(@Valid @RequestBody VerifyRequest body) {
        var phone = normalize(body.phone());
        // L'essai est compté dans sa propre écriture : il reste compté même si le code est faux.
        var attempt = db.sql("""
                UPDATE login_codes SET attempts = attempts + 1
                WHERE id = (SELECT id FROM login_codes WHERE phone = :p AND used_at IS NULL AND expires_at > now()
                            ORDER BY id DESC LIMIT 1) AND attempts < :max
                RETURNING id, code_hash, attempts""")
                .param("p", phone).param("max", MAX_ATTEMPTS).query(Attempt.class).optional()
                .orElseThrow(() -> ApiException.invalid("Code expiré. Demandez un nouveau code."));
        if (!MessageDigest.isEqual(attempt.codeHash().getBytes(StandardCharsets.UTF_8),
                hash(phone, body.code()).getBytes(StandardCharsets.UTF_8))) {
            throw ApiException.invalid("Code incorrect.");
        }
        return tx.execute(t -> {
            var known = db.sql("SELECT status FROM users WHERE phone = :p").param("p", phone).query(String.class).optional();
            if (known.isEmpty()) {
                if (blank(body.firstName()) || blank(body.lastName()) || body.role() == null) {
                    // Le code n'est pas consommé : l'application demande le nom, puis renvoie le même code.
                    throw ApiException.conflict("Nouveau compte : indiquez votre prénom, votre nom et votre rôle.");
                }
                db.sql("INSERT INTO users(phone, first_name, last_name, role, phone_verified) VALUES (:p, :f, :l, :r, TRUE)")
                        .param("p", phone).param("f", body.firstName().strip()).param("l", body.lastName().strip())
                        .param("r", body.role().name()).update();
            } else if (!known.get().equals("ACTIVE")) {
                throw ApiException.forbidden("Ce compte est suspendu. Contactez l'assistance.");
            }
            if (db.sql("UPDATE login_codes SET used_at = now() WHERE id = :id AND used_at IS NULL").param("id", attempt.id()).update() == 0) {
                throw ApiException.invalid("Code déjà utilisé. Demandez un nouveau code.");
            }
            var id = db.sql("UPDATE users SET last_login_at = now(), phone_verified = TRUE WHERE phone = :p RETURNING id")
                    .param("p", phone).query(Long.class).single();
            return new Session(token(id), user(id));
        });
    }

    @GetMapping("/me")
    User me(Principal me) {
        return user(Long.parseLong(me.getName()));
    }

    @PutMapping("/me")
    @Transactional
    User update(Principal me, @Valid @RequestBody UserUpdate u) {
        if ((u.latitude() == null) != (u.longitude() == null)) throw ApiException.invalid("Position incomplète.");
        db.sql("""
                UPDATE users SET first_name = :f, last_name = :l, email = :e, address = :a, district = :d, city = :c,
                                 latitude = :lat, longitude = :lng, updated_at = now() WHERE id = :id""")
                .param("f", u.firstName().strip()).param("l", u.lastName().strip()).param("e", u.email())
                .param("a", u.address()).param("d", u.district()).param("c", u.city())
                .param("lat", u.latitude()).param("lng", u.longitude()).param("id", Long.valueOf(me.getName())).update();
        return me(me);
    }

    /** Crée le premier administrateur. */
    @Override
    public void run(ApplicationArguments args) {
        if (blank(props.adminPhone())) return;
        db.sql("INSERT INTO users(phone, first_name, last_name, role) VALUES (:p, 'Admin', 'Innasso', 'ADMIN') ON CONFLICT (phone) DO NOTHING")
                .param("p", normalize(props.adminPhone())).update();
    }

    private User user(long id) {
        return db.sql("SELECT id, phone, email, first_name, last_name, role, address, district, city, latitude, longitude, avatar_file_id FROM users WHERE id = :id")
                .param("id", id).query(User.class).single();
    }

    private String token(long userId) {
        var now = Instant.now();
        var claims = JwtClaimsSet.builder().subject(Long.toString(userId)).issuedAt(now)
                .expiresAt(now.plus(Duration.ofDays(props.tokenDays()))).build();
        return jwt.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }

    private String hash(String phone, String code) {
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(props.jwtSecret().getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(("code:" + phone + ":" + code).getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String normalize(String phone) {
        var p = phone.replace(" ", "");
        if (!p.matches("\\+[1-9][0-9]{7,14}")) throw ApiException.invalid("Numéro de téléphone incorrect.");
        return p;
    }

    private static boolean blank(String s) { return s == null || s.isBlank(); }
}
