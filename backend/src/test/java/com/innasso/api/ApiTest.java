package com.innasso.api;

import static org.assertj.core.api.Assertions.assertThat;

import com.zaxxer.hikari.HikariDataSource;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.DriverManager;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.temporal.TemporalAdjusters;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Rejoue les parcours complets par HTTP, sur une vraie base PostgreSQL/PostGIS recréée à chaque lancement. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ApiTest {
    private static final String SERVER = System.getenv().getOrDefault("INNASSO_TEST_DB_SERVER", "jdbc:postgresql://localhost:5432/");
    private static final String DB_USER = System.getenv().getOrDefault("INNASSO_TEST_DB_USER", "innasso");
    private static final String DB_PASSWORD = System.getenv().getOrDefault("INNASSO_TEST_DB_PASSWORD", "innasso");
    private static final String ADMIN = "+22799999999";
    private static final Map<String, String> SMS = new ConcurrentHashMap<>();
    private static final AtomicInteger NUMBER = new AtomicInteger(90000000);

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r) throws Exception {
        try (var c = DriverManager.getConnection(SERVER + "postgres", DB_USER, DB_PASSWORD); var s = c.createStatement()) {
            s.execute("DROP DATABASE IF EXISTS innasso_test WITH (FORCE)");
            s.execute("CREATE DATABASE innasso_test");
        }
        r.add("spring.datasource.url", () -> SERVER + "innasso_test");
        r.add("spring.datasource.username", () -> DB_USER);
        r.add("spring.datasource.password", () -> DB_PASSWORD);
        r.add("innasso.jwt-secret", () -> "cle-de-test-uniquement-0123456789abcdef");
        var files = java.nio.file.Files.createTempDirectory("innasso-test");
        r.add("innasso.files-dir", files::toString);
        r.add("innasso.sms", () -> "test");
        r.add("innasso.admin-phone", () -> ADMIN);
        r.add("innasso.web-origins", () -> "https://site.example");
    }

    @TestConfiguration
    static class Config {
        @Bean
        SmsSender sms() { return (phone, text) -> SMS.put(phone, text.replaceAll("\\D", "")); }
    }

    record User(long id, String phone, String token) {}
    record Reply(int status, JsonNode body) {
        long id() { return body.get("id").asLong(); }
    }

    @Value("${local.server.port}") int port;
    @Autowired JdbcClient db;
    @Autowired HikariDataSource pool;
    private final HttpClient http = HttpClient.newHttpClient();
    private final JsonMapper json = JsonMapper.shared();
    private User admin;

    @BeforeEach
    void admin() {
        db.sql("DELETE FROM login_codes").update();
        admin = login(ADMIN, null);
    }

    /** Une connexion non rendue finit par bloquer toute l'API. */
    @AfterEach
    void connexionsRendues() throws InterruptedException {
        for (int i = 0; i < 40 && pool.getHikariPoolMXBean().getActiveConnections() > 0; i++) Thread.sleep(50);
        assertThat(pool.getHikariPoolMXBean().getActiveConnections()).isZero();
    }

    // --- Parcours ---------------------------------------------------------

    @Test
    void parcoursDevisJusquAuRetrait() {
        var client = client();
        var moussa = mechanic();
        var salif = mechanic();
        var request = brakes(client);

        var seen = get("/me/provider/requests", moussa).body();
        var row = find(seen, request);
        assertThat(row.get("distanceKm").asDouble()).isLessThan(3);
        assertThat(row.has("address")).isFalse();
        assertThat(row.has("latitude")).isFalse();
        assertThat(row.toString()).doesNotContain("portail bleu").doesNotContain(client.phone());

        var q1 = post("/requests/" + request + "/quotes", moussa, Map.of("amount", 35000, "message", "Pièces comprises")).id();
        var q2 = post("/requests/" + request + "/quotes", salif, Map.of("amount", 40000)).id();
        assertThat(post("/requests/" + request + "/quotes", moussa, Map.of("amount", 1000)).status()).isEqualTo(409); // RG04
        assertThat(get("/requests/" + request + "/quotes", client).body()).hasSize(2);

        var accepted = post("/quotes/" + q1 + "/accept", client, null);
        assertThat(accepted.status()).isEqualTo(201);
        assertThat(post("/quotes/" + q2 + "/accept", client, null).status()).isEqualTo(409); // RG05
        var booking = "/bookings/" + accepted.id();
        assertThat(get(booking, moussa).body().get("address").asString()).contains("portail bleu");
        assertThat(get(booking, salif).status()).isEqualTo(404);

        assertThat(post(booking + "/payment", client, Map.of("method", "MOBILE_MONEY")).status()).isEqualTo(409);
        assertThat(post(booking + "/review", client, Map.of("rating", 5)).status()).isEqualTo(409); // RG07
        assertThat(post(booking + "/start", client, null).status()).isEqualTo(403);
        assertThat(post(booking + "/start", moussa, null).status()).isEqualTo(200);
        assertThat(post(booking + "/complete", moussa, null).status()).isEqualTo(200);

        var payment = post(booking + "/payment", client, Map.of("method", "MOBILE_MONEY"));
        assertThat(payment.status()).isEqualTo(201);
        assertThat(balance(moussa)).isZero();
        assertThat(post("/admin/payments/" + payment.id() + "/confirmation", client, Map.of("approved", true)).status()).isEqualTo(403);
        assertThat(post("/admin/payments/" + payment.id() + "/confirmation", admin, Map.of("approved", true)).status()).isEqualTo(200);
        assertThat(post("/admin/payments/" + payment.id() + "/confirmation", admin, Map.of("approved", true)).status()).isEqualTo(409);
        assertThat(balance(moussa)).isEqualTo(29750); // 35 000 moins 15 %

        assertThat(post(booking + "/review", client, Map.of("rating", 4, "comment", "Bon travail")).status()).isEqualTo(201);
        assertThat(post(booking + "/review", client, Map.of("rating", 1)).status()).isEqualTo(409); // RG06
        var profile = get("/providers/" + moussa.id(), null).body();
        assertThat(profile.get("averageRating").asDouble()).isEqualTo(4);
        assertThat(profile.toString()).doesNotContain(moussa.phone());

        assertThat(post("/me/provider/withdrawals", moussa, Map.of("amount", 29751)).status()).isEqualTo(409); // RG10
        var w = post("/me/provider/withdrawals", moussa, Map.of("amount", 20000)).id();
        assertThat(balance(moussa)).isEqualTo(9750);
        assertThat(post("/admin/withdrawals/" + w + "/processing", admin, Map.of("approved", false, "reason", "Numéro refusé")).status()).isEqualTo(200);
        assertThat(balance(moussa)).isEqualTo(29750);
        assertThat(post("/admin/withdrawals/" + w + "/processing", admin, Map.of("approved", true)).status()).isEqualTo(409);
        assertThat(db.sql("SELECT count(*) FROM audit_logs WHERE entity_type = 'withdrawals' AND entity_id = :w").param("w", w)
                .query(Integer.class).single()).isEqualTo(2); // RG13
    }

    @Test
    void commissionDesEspecesRetenueSurLeProchainPaiement() {
        var client = client();
        var pro = mechanic();
        var pack = pack(pro, 15000);

        var first = done(client, pro, pack, 9);
        assertThat(post(first + "/payment", client, Map.of("method", "CASH")).status()).isEqualTo(201);
        assertThat(wallet(pro).get("commissionDue").asLong()).isZero(); // rien tant que le prestataire n'a pas confirmé
        assertThat(post(first + "/payment/cash-receipt", client, Map.of("received", true)).status()).isEqualTo(403);
        assertThat(post(first + "/payment/cash-receipt", pro, Map.of("received", true)).status()).isEqualTo(204);
        assertThat(wallet(pro).get("commissionDue").asLong()).isEqualTo(2250);
        assertThat(balance(pro)).isZero();

        var second = done(client, pro, pack, 11);
        var payment = post(second + "/payment", client, Map.of("method", "MOBILE_MONEY")).id();
        post("/admin/payments/" + payment + "/confirmation", admin, Map.of("approved", true));
        assertThat(balance(pro)).isEqualTo(10500); // 12 750 moins 2 250
        assertThat(wallet(pro).get("commissionDue").asLong()).isZero();
        assertThat(wallet(pro).get("operations")).hasSize(2);
    }

    @Test
    void litigeSuspendLePaiementMobileMoney() {
        var client = client();
        var pro = mechanic();
        var booking = done(client, pro, pack(pro, 8000), 9);
        var payment = post(booking + "/payment", client, Map.of("method", "MOBILE_MONEY")).id();
        var dispute = post(booking + "/disputes", client, Map.of("reason", "Le travail est mal fait"));
        assertThat(dispute.status()).isEqualTo(201);
        assertThat(post(booking + "/disputes", pro, Map.of("reason", "Autre")).status()).isEqualTo(409);
        assertThat(post("/admin/payments/" + payment + "/confirmation", admin, Map.of("approved", true)).status()).isEqualTo(409);
        assertThat(post("/admin/disputes/" + dispute.id() + "/resolution", admin, Map.of("resolution", "Travail repris")).status()).isEqualTo(200); // RG11
        assertThat(post("/admin/payments/" + payment + "/confirmation", admin, Map.of("approved", true)).status()).isEqualTo(200);
        assertThat(balance(pro)).isEqualTo(6800);
    }

    @Test
    void reservationRespecteHorairesEtCreneaux() {
        var client = client();
        var pro = mechanic();
        var pack = pack(pro, 8000);
        assertThat(book(client, pack, monday(), 9).status()).isEqualTo(201);
        assertThat(book(client, pack, monday(), 9).status()).isEqualTo(409); // déjà pris
        assertThat(book(client, pack, monday(), 10).status()).isEqualTo(201); // juste après
        assertThat(book(client, pack, monday(), 20).status()).isEqualTo(409); // fermé
        assertThat(book(client, pack, monday().plusDays(6), 9).status()).isEqualTo(409); // dimanche
        assertThat(book(client, pack, monday().minusYears(1), 9).status()).isEqualTo(400); // passé
        assertThat(book(pro, pack, monday(), 14).status()).isEqualTo(403);
    }

    @Test
    void messagesReservesAuxDeuxParties() {
        var client = client();
        var pro = mechanic();
        var booking = "/bookings/" + book(client, pack(pro, 8000), monday(), 9).id();
        assertThat(post(booking + "/messages", pro, Map.of("content", "Où puis-je me garer ?")).status()).isEqualTo(201);
        assertThat(post(booking + "/messages", client, Map.of("content", "Devant le portail.")).status()).isEqualTo(201);
        assertThat(get(booking + "/messages", client).body()).hasSize(2);
        assertThat(get(booking + "/messages", client()).status()).isEqualTo(404);
        assertThat(post(booking + "/messages", mechanic(), Map.of("content", "?")).status()).isEqualTo(404);
        assertThat(get("/notifications", client).body().toString()).contains("Nouveau message");
        assertThat(post(booking + "/cancel", client, Map.of("reason", "Voiture vendue")).body().get("status").asString()).isEqualTo("CANCELLED");
    }

    // --- Visibilité et recherche -------------------------------------------

    @Test
    void demandeVueSeulementParLesBonsPrestataires() {
        var request = brakes(client());
        assertThat(find(get("/me/provider/requests", mechanic()).body(), request)).isNotNull();
        assertThat(find(get("/me/provider/requests", provider("MENUISIER", 13.52, 2.11, true)).body(), request)).isNull();
        var far = provider("MECANICIEN", 13.80, 8.98, true); // Zinder
        assertThat(find(get("/me/provider/requests", far).body(), request)).isNull();
        assertThat(post("/requests/" + request + "/quotes", far, Map.of("amount", 5000)).status()).isEqualTo(404);
        var unverified = provider("MECANICIEN", 13.52, 2.11, false);
        assertThat(find(get("/me/provider/requests", unverified).body(), request)).isNull();
        assertThat(post("/requests/" + request + "/quotes", unverified, Map.of("amount", 5000)).status()).isEqualTo(404);
        assertThat(get("/providers/" + unverified.id(), null).status()).isEqualTo(404);
    }

    @Test
    void recherchePubliqueParMetierEtDistance() {
        var near = provider("NOUNOU", 13.400, 2.110, true);
        var other = provider("NOUNOU", 13.440, 2.110, true); // environ 4,4 km plus loin
        var all = get("/providers?category=NOUNOU&lat=13.40&lng=2.11", null).body();
        assertThat(all.get(0).get("id").asLong()).isEqualTo(near.id());
        assertThat(all.get(1).get("distanceKm").asDouble()).isBetween(4.0, 5.0);
        var close = get("/providers?category=NOUNOU&lat=13.40&lng=2.11&maxKm=2", null).body();
        assertThat(find(close, near.id())).isNotNull();
        assertThat(find(close, other.id())).isNull();
        assertThat(get("/providers?maxKm=2", null).status()).isEqualTo(400);
        assertThat(get("/providers?q=%25", null).body()).isEmpty(); // le caractère % est cherché tel quel
        assertThat(get("/categories", null).body()).hasSize(3);
    }

    @Test
    void ajouterUnMetierSensibleRelanceLaVerification() {
        var pro = mechanic();
        var saved = put("/me/provider", pro, profile("MECANICIEN", "NOUNOU"));
        assertThat(saved.body().get("verificationStatus").asString()).isEqualTo("PENDING");
        assertThat(saved.body().get("verificationLevel").asString()).isEqualTo("ENHANCED");
        assertThat(saved.body().get("commissionRate").asInt()).isEqualTo(15);
        assertThat(put("/me/provider", pro, profile("PILOTE")).status()).isEqualTo(400);
    }

    // --- Saisie et sécurité -------------------------------------------------

    @Test
    void champsPropresAuMetierControles() {
        var client = client();
        var fields = db.sql("SELECT f.label, f.id FROM category_fields f JOIN service_categories c ON c.id = f.category_id WHERE c.code = 'MENUISIER'")
                .query(rs -> { var m = new java.util.HashMap<String, String>(); while (rs.next()) m.put(rs.getString(1), rs.getString(2)); return m; });
        var kind = fields.get("De quoi s’agit-il");
        assertThat(post("/requests", client, request("MENUISIER", Map.of())).status()).isEqualTo(400);
        assertThat(post("/requests", client, request("MENUISIER", Map.of(kind, "Démolition"))).status()).isEqualTo(400);
        assertThat(post("/requests", client, request("MECANICIEN", Map.of(kind, "Réparation"))).status()).isEqualTo(400);
        assertThat(post("/requests", client, request("MENUISIER", Map.of(kind, "Réparation"))).status()).isEqualTo(201);
        var empty = post("/requests", client, Map.of("category", "MENUISIER"));
        assertThat(empty.status()).isEqualTo(400);
        assertThat(empty.body().get("fields").has("title")).isTrue();
    }

    @Test
    void codeSmsLimiteEnEssaisEtEnEnvois() {
        var phone = phone();
        assertThat(post("/auth/code", null, Map.of("phone", phone)).status()).isEqualTo(204);
        var good = SMS.get(phone);
        var wrong = good.equals("000000") ? "000001" : "000000";
        var signup = Map.of("phone", phone, "code", good, "firstName", "A", "lastName", "B", "role", "CLIENT");
        for (int i = 0; i < 5; i++) {
            assertThat(post("/auth/verify", null, Map.of("phone", phone, "code", wrong)).status()).isEqualTo(400);
        }
        assertThat(post("/auth/verify", null, signup).status()).isEqualTo(400); // bon code, mais trop tard
        assertThat(post("/auth/code", null, Map.of("phone", phone)).status()).isEqualTo(204);
        assertThat(post("/auth/code", null, Map.of("phone", phone)).status()).isEqualTo(204);
        assertThat(post("/auth/code", null, Map.of("phone", phone)).status()).isEqualTo(429);
    }

    @Test
    void inscriptionSansNomPuisCodeUtilisableUneSeuleFois() {
        var phone = phone();
        post("/auth/code", null, Map.of("phone", phone));
        var code = SMS.get(phone);
        assertThat(post("/auth/verify", null, Map.of("phone", phone, "code", code)).status()).isEqualTo(409);
        assertThat(post("/auth/verify", null, Map.of("phone", phone, "code", code, "firstName", "A", "lastName", "B", "role", "ADMIN")).status()).isEqualTo(400);
        var ok = Map.of("phone", phone, "code", code, "firstName", "A", "lastName", "B", "role", "CLIENT");
        assertThat(post("/auth/verify", null, ok).status()).isEqualTo(200);
        assertThat(post("/auth/verify", null, ok).status()).isEqualTo(400);
        assertThat(db.sql("SELECT count(*) FROM login_codes WHERE code_hash LIKE '%' || :c || '%' AND length(code_hash) < 64")
                .param("c", code).query(Integer.class).single()).isZero();
    }

    @Test
    void accesProtegesEtSuspensionImmediate() {
        var client = client();
        assertThat(get("/me", null).status()).isEqualTo(401);
        assertThat(get("/me", new User(0, "", client.token() + "x")).status()).isEqualTo(401);
        assertThat(get("/admin/disputes/open", client).status()).isEqualTo(403);
        assertThat(get("/me/provider/wallet", client).status()).isEqualTo(403);
        assertThat(get("/requests/" + brakes(client()) + "/quotes", client).status()).isEqualTo(404); // demande d'autrui
        assertThat(post("/admin/users/" + client.id() + "/status", admin, Map.of("approved", false)).status()).isEqualTo(400);
        assertThat(post("/admin/users/" + client.id() + "/status", admin, Map.of("approved", false, "reason", "Fraude")).status()).isEqualTo(200);
        assertThat(get("/me", client).status()).isEqualTo(401);
    }

    // --- Fichiers -----------------------------------------------------------

    @Test
    void photoDeDemandeSansPositionEtVisibleParLesBonsPrestataires() throws Exception {
        var client = client();
        var request = brakes(client);
        var raw = withExif(photo(3000, 1500));
        assertThat(new String(raw, StandardCharsets.ISO_8859_1)).contains("POSITION-GPS");
        var id = upload("POST", "/requests/" + request + "/photos", client, raw, Map.of()).body().get("fileId").asString();

        var bytes = download(id, client).body();
        assertThat(new String(bytes, StandardCharsets.ISO_8859_1)).doesNotContain("Exif").doesNotContain("POSITION-GPS");
        var image = javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(bytes));
        assertThat(List.of(image.getWidth(), image.getHeight())).containsExactly(800, 1600); // réduite et remise à l'endroit

        var pro = mechanic();
        assertThat(get("/requests/" + request + "/photos", pro).body()).hasSize(1);
        assertThat(download(id, pro).statusCode()).isEqualTo(200);
        assertThat(download(id, provider("MENUISIER", 13.52, 2.11, true)).statusCode()).isEqualTo(404);
        assertThat(download(id, client()).statusCode()).isEqualTo(404);
        assertThat(download(id, null).statusCode()).isEqualTo(404);

        // Une fois un autre prestataire choisi, celui-ci perd l'accès et l'élu le garde.
        var chosen = mechanic();
        post("/requests/" + request + "/quotes", pro, Map.of("amount", 9000));
        var quote = post("/requests/" + request + "/quotes", chosen, Map.of("amount", 8000)).id();
        post("/quotes/" + quote + "/accept", client, null);
        assertThat(download(id, pro).statusCode()).isEqualTo(404);
        assertThat(download(id, chosen).statusCode()).isEqualTo(200);
        assertThat(upload("POST", "/requests/" + request + "/photos", client, raw, Map.of()).status()).isEqualTo(409);
    }

    @Test
    void justificatifsPrivesEtExigesPourLaValidation() {
        var nanny = provider("NOUNOU", 13.52, 2.11, false);
        var verify = "/admin/providers/" + nanny.id() + "/verification";
        assertThat(upload("POST", "/me/provider/documents", nanny, photo(40, 30), Map.of("type", "ID_CARD", "consent", "false")).status()).isEqualTo(400);
        var pdf = "%PDF-1.4 essai".getBytes(StandardCharsets.US_ASCII);
        var file = document(nanny, "ID_CARD", pdf).body().get("fileId").asString();
        var refused = post(verify, admin, Map.of("approved", true));
        assertThat(refused.status()).isEqualTo(409);
        assertThat(refused.body().get("detail").asString()).contains("justificatif de domicile", "référence");
        assertThat(get("/me/provider", nanny).body().get("verificationStatus").asString()).isEqualTo("PENDING");

        assertThat(download(file, null).statusCode()).isEqualTo(404);
        assertThat(download(file, mechanic()).statusCode()).isEqualTo(404);
        assertThat(download(file, client()).statusCode()).isEqualTo(404);
        assertThat(get("/admin/providers/" + nanny.id() + "/documents", client()).status()).isEqualTo(403);
        assertThat(download(file, nanny).statusCode()).isEqualTo(200);
        var seen = download(file, admin);
        assertThat(seen.body()).isEqualTo(pdf);
        assertThat(seen.headers().firstValue("Content-Disposition").orElseThrow()).startsWith("attachment");
        assertThat(seen.headers().firstValue("Cache-Control").orElseThrow()).contains("no-store");
        assertThat(seen.headers().firstValue("X-Content-Type-Options")).contains("nosniff");
        assertThat(db.sql("SELECT count(*) FROM audit_logs WHERE action = 'DOCUMENT_VIEWED' AND new_values->>'file' = :f")
                .param("f", file).query(Integer.class).single()).isEqualTo(1);

        document(nanny, "PROOF_OF_ADDRESS", photo(40, 30));
        document(nanny, "REFERENCE", photo(40, 30));
        assertThat(post(verify, admin, Map.of("approved", true)).status()).isEqualTo(200);
        var docs = get("/me/provider/documents", nanny).body();
        assertThat(docs.get(0).get("status").asString()).isEqualTo("APPROVED");
        assertThat(send("DELETE", "/me/provider/documents/" + docs.get(0).get("id").asLong(), nanny, null).status()).isEqualTo(404);
    }

    @Test
    void dossierRefusePuisCorrige() {
        var pro = provider("MECANICIEN", 13.52, 2.11, false);
        var verify = "/admin/providers/" + pro.id() + "/verification";
        document(pro, "ID_CARD", photo(40, 30));
        assertThat(post(verify, admin, Map.of("approved", false, "reason", "Photo floue")).status()).isEqualTo(200);
        var bad = get("/me/provider/documents", pro).body().get(0);
        assertThat(bad.get("rejectionReason").asString()).isEqualTo("Photo floue");
        assertThat(send("DELETE", "/me/provider/documents/" + bad.get("id").asLong(), pro, null).status()).isEqualTo(204);
        assertThat(download(bad.get("fileId").asString(), pro).statusCode()).isEqualTo(404);
        document(pro, "ID_CARD", photo(40, 30));
        assertThat(post(verify, admin, Map.of("approved", true)).status()).isEqualTo(200);
    }

    @Test
    void portraitEtRealisationsPublics() {
        var pro = mechanic();
        var first = upload("PUT", "/me/avatar", pro, photo(900, 900), Map.of()).body().get("fileId").asString();
        var second = upload("PUT", "/me/avatar", pro, photo(50, 50), Map.of()).body().get("fileId").asString();
        assertThat(download(first, null).statusCode()).isEqualTo(404); // l'ancien portrait est effacé
        assertThat(download(second, null).statusCode()).isEqualTo(200);
        var work = upload("POST", "/me/provider/portfolio", pro, photo(80, 60), Map.of("caption", "Freins avant")).body();
        var shown = get("/providers/" + pro.id(), null).body();
        assertThat(shown.get("avatarFileId").asString()).isEqualTo(second);
        assertThat(shown.get("portfolio").get(0).get("caption").asString()).isEqualTo("Freins avant");
        assertThat(send("DELETE", "/me/provider/portfolio/" + work.get("id").asLong(), mechanic(), null).status()).isEqualTo(404);
        assertThat(send("DELETE", "/me/provider/portfolio/" + work.get("id").asLong(), pro, null).status()).isEqualTo(204);
        assertThat(download(work.get("fileId").asString(), null).statusCode()).isEqualTo(404);
    }

    @Test
    void photosDeMessageEtDeSignalement() {
        var client = client();
        var pro = mechanic();
        var booking = done(client, pro, pack(pro, 8000), 9);
        var photo = upload("POST", booking + "/messages/photo", client, photo(40, 30), Map.of()).body().get("fileId").asString();
        assertThat(get(booking + "/messages", pro).body().get(0).get("imageFileId").asString()).isEqualTo(photo);
        assertThat(download(photo, pro).statusCode()).isEqualTo(200);
        assertThat(download(photo, client()).statusCode()).isEqualTo(404);
        assertThat(upload("POST", booking + "/messages/photo", client(), photo(40, 30), Map.of()).status()).isEqualTo(404);

        var dispute = post(booking + "/disputes", client, Map.of("reason", "Le travail est mal fait")).id();
        var proof = upload("POST", "/disputes/" + dispute + "/photos", client, photo(40, 30), Map.of()).body().get("fileId").asString();
        assertThat(upload("POST", "/disputes/" + dispute + "/photos", pro, photo(40, 30), Map.of()).status()).isEqualTo(404);
        assertThat(get("/admin/disputes/" + dispute + "/photos", admin).body().get(0).asString()).isEqualTo(proof);
        assertThat(download(proof, admin).statusCode()).isEqualTo(200);
        assertThat(download(proof, pro).statusCode()).isEqualTo(404);
    }

    @Test
    void fichiersRefuses() throws Exception {
        var pro = mechanic();
        var before = db.sql("SELECT count(*) FROM stored_files").query(Integer.class).single();
        for (var bad : List.of("<svg onload='alert(1)'/>".getBytes(), "%PDF-1.4 essai".getBytes(), new byte[0],
                java.util.Arrays.copyOf(photo(400, 300), 60), hugePng())) {
            assertThat(upload("POST", "/me/provider/portfolio", pro, bad, Map.of()).status()).isEqualTo(400);
        }
        assertThat(upload("POST", "/me/provider/portfolio", pro, new byte[10_600_000], Map.of()).status()).isEqualTo(413);
        assertThat(post("/me/provider/portfolio", pro, Map.of()).status()).isEqualTo(400);
        assertThat(db.sql("SELECT count(*) FROM stored_files").query(Integer.class).single()).isEqualTo(before);
        var request = brakes(client());
        assertThat(upload("POST", "/requests/" + request + "/photos", client(), photo(40, 30), Map.of()).status()).isEqualTo(404);
        var client = client();
        var mine = brakes(client);
        for (int i = 0; i < 5; i++) assertThat(upload("POST", "/requests/" + mine + "/photos", client, photo(40, 30), Map.of()).status()).isEqualTo(201);
        assertThat(upload("POST", "/requests/" + mine + "/photos", client, photo(40, 30), Map.of()).status()).isEqualTo(409);
    }

    // --- Back-office --------------------------------------------------------

    @Test
    void backOfficeReserveAuxAdministrateurs() {
        for (var path : List.of("/admin/users", "/admin/activity", "/admin/finance", "/admin/transactions", "/admin/indicators", "/admin/categories")) {
            assertThat(get(path, client()).status()).as(path).isEqualTo(403);
            assertThat(get(path, null).status()).as(path).isEqualTo(401);
            assertThat(get(path, admin).status()).as(path).isEqualTo(200);
        }
    }

    @Test
    void rechercheDesUtilisateurs() {
        var client = client();
        var found = get("/admin/users?role=CLIENT&status=ACTIVE&q=" + client.phone().substring(4), admin).body().get("items");
        assertThat(found).hasSize(1);
        assertThat(found.get(0).get("missionsCount").asInt()).isZero();
        assertThat(get("/admin/users?role=PROVIDER&q=" + client.phone().substring(4), admin).body().get("items")).isEmpty();
        assertThat(get("/admin/users?page=-1", admin).status()).isEqualTo(400);
    }

    @Test
    void suiviDesDemandesEtRelance() {
        var pro = mechanic();
        var client = client();
        var request = brakes(client);
        assertThat(stage(request)).isEqualTo("NO_QUOTE");
        db.sql("UPDATE service_requests SET created_at = now() - interval '3 days' WHERE id = :id").param("id", request).update();
        assertThat(get("/admin/activity", admin).body().get("waiting").asInt()).isPositive();

        assertThat(post("/admin/requests/" + request + "/reminder", admin, null).body().get("notified").asInt()).isPositive();
        assertThat(get("/notifications", pro).body().toString()).contains("Un client attend votre devis");
        assertThat(post("/admin/requests/" + request + "/reminder", admin, null).status()).isEqualTo(409);

        var quote = post("/requests/" + request + "/quotes", pro, Map.of("amount", 20000)).id();
        assertThat(stage(request)).isEqualTo("QUOTED");
        var booking = post("/quotes/" + quote + "/accept", client, null).id();
        assertThat(stage(request)).isEqualTo("SCHEDULED");
        for (var query : List.of("request=" + request, "booking=" + booking)) {
            var detail = get("/admin/activity/detail?" + query, admin).body();
            assertThat(detail.get("info").get("amount").asLong()).isEqualTo(20000);
            assertThat(detail.get("fields").get("Marque et modèle").asString()).isEqualTo("Toyota Corolla");
            assertThat(detail.get("quotes")).hasSize(1);
        }
        assertThat(get("/admin/activity/detail", admin).status()).isEqualTo(404);
    }

    @Test
    void litigeExamineAvecSesMessages() {
        var client = client();
        var pro = mechanic();
        var booking = done(client, pro, pack(pro, 9000), 11);
        var photo = upload("POST", booking + "/messages/photo", client, photo(40, 30), Map.of()).body().get("fileId").asString();
        assertThat(get("/admin" + booking + "/messages", admin).status()).isEqualTo(404); // pas de litige, pas de lecture
        assertThat(download(photo, admin).statusCode()).isEqualTo(404);

        var dispute = post(booking + "/disputes", client, Map.of("reason", "Le travail est mal fait")).id();
        assertThat(get("/admin" + booking + "/messages", admin).body()).hasSize(1);
        assertThat(download(photo, admin).statusCode()).isEqualTo(200);
        assertThat(db.sql("SELECT count(*) FROM audit_logs WHERE action = 'MESSAGES_VIEWED' AND entity_id = :b")
                .param("b", Long.valueOf(booking.substring("/bookings/".length()))).query(Integer.class).single()).isEqualTo(1);
        assertThat(post("/admin/disputes/" + dispute + "/review", admin, null).status()).isEqualTo(200);
        assertThat(post("/admin/disputes/" + dispute + "/review", admin, null).status()).isEqualTo(409);
        var row = find(get("/admin/disputes/open", admin).body(), dispute);
        assertThat(row.get("status").asString()).isEqualTo("UNDER_REVIEW");
        assertThat(row.get("amount").asLong()).isEqualTo(9000);
    }

    @Test
    void financesEtIndicateurs() {
        var before = get("/admin/finance", admin).body();
        var client = client();
        var pro = mechanic();
        var booking = done(client, pro, pack(pro, 10000), 8);
        post(booking + "/payment", client, Map.of("method", "CASH"));
        post(booking + "/payment/cash-receipt", pro, Map.of("received", true));
        post(booking + "/review", client, Map.of("rating", 5));

        var after = get("/admin/finance", admin).body();
        assertThat(after.get("volume").asLong() - before.get("volume").asLong()).isEqualTo(10000);
        assertThat(after.get("commissions").asLong() - before.get("commissions").asLong()).isEqualTo(1500);
        assertThat(get("/admin/transactions", admin).body().get("items").get(0).get("providerAmount").asLong()).isEqualTo(8500);
        for (var period : List.of("WEEKS", "MONTH", "YEAR")) {
            var i = get("/admin/indicators?period=" + period, admin).body();
            var points = i.get("points");
            if (period.equals("WEEKS")) assertThat(points).hasSize(8);
            assertThat(points.get(points.size() - 1).get("missions").asInt()).as(period).isPositive();
            assertThat(i.get("figures").get("rating").asDouble()).isPositive();
            assertThat(i.get("trades").get(0).get("name").asString()).isEqualTo("Mécanicien");
        }
    }

    @Test
    void catalogueModifiableSansPerdreLesAnciennesReponses() {
        var family = get("/admin/categories", admin).body().get("families").get(1).get("id").asLong();
        var question = Map.of("label", "Type de panne", "type", "SELECT", "required", true, "options", List.of("Fuite", "Bouchon"));
        assertThat(post("/admin/categories", admin, trade("Plombier", family, false, List.of(Map.of("label", "X", "type", "SELECT", "required", true)))).status()).isEqualTo(400);
        var id = post("/admin/categories", admin, trade("Plombier", family, false, List.of(question))).id();
        assertThat(post("/admin/categories", admin, trade("plombier", family, false, List.of())).status()).isEqualTo(409);
        assertThat(get("/categories", null).body()).hasSize(3); // encore fermé

        var field = field(id).get("id").asLong();
        assertThat(put("/admin/categories/" + id, admin, trade("Plombier", family, true, List.of(Map.of("id", field, "label", "Panne", "type", "SELECT",
                "required", true, "options", List.of("Fuite", "Autre"))))).status()).isEqualTo(200);
        assertThat(field(id).get("id").asLong()).isEqualTo(field);
        assertThat(get("/categories", null).body()).hasSize(4);
        var request = post("/requests", client(), request("PLOMBIER", Map.of(Long.toString(field), "Autre"))).id();

        // Un changement de type archive l'ancienne question : la réponse déjà donnée reste lisible.
        assertThat(put("/admin/categories/" + id, admin, trade("Plombier", family, false, List.of(Map.of("id", field, "label", "Panne", "type", "TEXT", "required", false)))).status()).isEqualTo(200);
        assertThat(field(id).get("id").asLong()).isNotEqualTo(field);
        assertThat(get("/admin/activity/detail?request=" + request, admin).body().get("fields").get("Panne").asString()).isEqualTo("Autre");
        assertThat(get("/categories", null).body()).hasSize(3);
        assertThat(post("/requests", client(), request("PLOMBIER", Map.of())).status()).isEqualTo(400);
    }

    private static Map<String, Object> trade(String name, long family, boolean active, List<Map<String, Object>> fields) {
        return Map.of("name", name, "description", "Eau et sanitaires", "familyId", family, "verificationLevel", "STANDARD", "active", active, "fields", fields);
    }

    private JsonNode field(long trade) { return find(get("/admin/categories", admin).body().get("trades"), trade).get("fields").get(0); }

    private String stage(long request) {
        for (var n : get("/admin/activity", admin).body().get("items")) if (n.get("requestId").asLong(0) == request) return n.get("stage").asString();
        return null;
    }

    // --- Actions simultanées ------------------------------------------------

    @Test
    void deuxDevisAcceptesEnMemeTempsNeDonnentQuUneMission() throws Exception {
        var client = client();
        var request = brakes(client);
        var a = post("/requests/" + request + "/quotes", mechanic(), Map.of("amount", 1000)).id();
        var b = post("/requests/" + request + "/quotes", mechanic(), Map.of("amount", 2000)).id();
        var replies = together(() -> post("/quotes/" + a + "/accept", client, null), () -> post("/quotes/" + b + "/accept", client, null));
        assertThat(replies.stream().map(Reply::status)).containsExactlyInAnyOrder(201, 409);
    }

    @Test
    void retraitsSimultanesNeDepassentPasLeSolde() throws Exception {
        var pro = mechanic();
        db.sql("UPDATE wallets SET balance = 10000 WHERE provider_id = :p").param("p", pro.id()).update();
        Callable<Reply> withdraw = () -> post("/me/provider/withdrawals", pro, Map.of("amount", 7000));
        assertThat(together(withdraw, withdraw, withdraw).stream().map(Reply::status)).containsExactlyInAnyOrder(201, 409, 409);
        assertThat(balance(pro)).isEqualTo(3000);
    }

    // --- Outils -------------------------------------------------------------

    private User client() { return login(phone(), "CLIENT"); }

    private User mechanic() { return provider("MECANICIEN", 13.525, 2.115, true); }

    private User provider(String category, double lat, double lng, boolean approved) {
        var pro = login(phone(), "PROVIDER");
        assertThat(put("/me", pro, Map.of("firstName", "Moussa", "lastName", "Abdou", "city", "Niamey", "district", "Plateau",
                "latitude", lat, "longitude", lng)).status()).isEqualTo(200);
        assertThat(put("/me/provider", pro, profile(category)).status()).isEqualTo(200);
        var week = java.util.stream.IntStream.rangeClosed(1, 6).mapToObj(d -> Map.of("weekday", d, "startTime", "08:00", "endTime", "18:00")).toList();
        assertThat(put("/me/provider/availability", pro, Map.of("slots", week)).status()).isEqualTo(200);
        if (!approved) return pro;
        for (var type : category.equals("NOUNOU") ? List.of("ID_CARD", "PROOF_OF_ADDRESS", "REFERENCE") : List.of("ID_CARD")) {
            assertThat(document(pro, type, photo(40, 30)).status()).isEqualTo(201);
        }
        assertThat(post("/admin/providers/" + pro.id() + "/verification", admin, Map.of("approved", true)).status()).isEqualTo(200);
        return pro;
    }

    private static Map<String, Object> profile(String... categories) {
        return Map.of("headline", "Freins, moteur et entretien", "experienceYears", 12, "interventionRadiusKm", 10,
                "acceptsNewRequests", true, "categories", List.of(categories));
    }

    private long pack(User pro, long price) {
        return post("/me/provider/packages", pro, Map.of("category", "MECANICIEN", "name", "Vidange", "price", price, "durationMinutes", 60)).id();
    }

    private Map<String, Object> request(String category, Map<String, String> fields) {
        return Map.of("category", category, "title", "Freins, Toyota Corolla", "description", "Les freins grincent.", "serviceMode", "AT_HOME",
                "address", "Rue 12, portail bleu", "district", "Plateau", "city", "Niamey", "latitude", 13.52, "longitude", 2.11, "fields", fields);
    }

    private long brakes(User client) {
        var model = db.sql("SELECT id FROM category_fields WHERE label = 'Marque et modèle'").query(String.class).single();
        var r = post("/requests", client, request("MECANICIEN", Map.of(model, "Toyota Corolla")));
        assertThat(r.status()).isEqualTo(201);
        return r.id();
    }

    private static LocalDate monday() {
        return LocalDate.now(ZoneId.of("Africa/Niamey")).with(TemporalAdjusters.next(DayOfWeek.MONDAY));
    }

    private Reply book(User client, long pack, LocalDate day, int hour) {
        var start = day.atTime(LocalTime.of(hour, 0)).atZone(ZoneId.of("Africa/Niamey")).toOffsetDateTime();
        return post("/bookings", client, Map.of("packageId", pack, "start", start.toString(), "serviceMode", "AT_HOME", "address", "Rue 12"));
    }

    private String done(User client, User pro, long pack, int hour) {
        var booking = "/bookings/" + book(client, pack, monday(), hour).id();
        assertThat(post(booking + "/start", pro, null).status()).isEqualTo(200);
        assertThat(post(booking + "/complete", client, null).status()).isEqualTo(200);
        return booking;
    }

    private JsonNode wallet(User pro) { return get("/me/provider/wallet", pro).body(); }
    private long balance(User pro) { return wallet(pro).get("balance").asLong(); }

    private static JsonNode find(JsonNode list, long id) {
        for (var n : list) if (n.get("id").asLong() == id) return n;
        return null;
    }

    private static String phone() { return "+227" + NUMBER.incrementAndGet(); }

    private User login(String phone, String role) {
        assertThat(post("/auth/code", null, Map.of("phone", phone)).status()).isEqualTo(204);
        var body = new java.util.HashMap<String, Object>(Map.of("phone", phone, "code", SMS.get(phone)));
        if (role != null) body.putAll(Map.of("firstName", "Aminata", "lastName", "Diallo", "role", role));
        var r = post("/auth/verify", null, body);
        assertThat(r.status()).isEqualTo(200);
        return new User(r.body().get("user").get("id").asLong(), phone, r.body().get("token").asString());
    }

    @SafeVarargs
    private static List<Reply> together(Callable<Reply>... calls) throws Exception {
        try (var pool = Executors.newFixedThreadPool(calls.length)) {
            var out = new java.util.ArrayList<Reply>();
            for (var f : pool.invokeAll(List.of(calls))) out.add(f.get());
            return out;
        }
    }

    private Reply document(User pro, String type, byte[] data) {
        return upload("POST", "/me/provider/documents", pro, data, Map.of("type", type, "consent", "true"));
    }

    private static byte[] photo(int width, int height) {
        try {
            var out = new java.io.ByteArrayOutputStream();
            javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(width, height, java.awt.image.BufferedImage.TYPE_INT_RGB), "jpg", out);
            return out.toByteArray();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Ajoute à un JPEG un bloc EXIF : orientation « tournée de 90° » et un texte témoin. */
    private static byte[] withExif(byte[] jpeg) {
        var exif = java.nio.ByteBuffer.allocate(6 + 8 + 2 + 12 + 4 + 12);
        exif.put("Exif\0\0".getBytes()).put("MM".getBytes()).putShort((short) 42).putInt(8)
                .putShort((short) 1).putShort((short) 0x0112).putShort((short) 3).putInt(1).putShort((short) 6).putShort((short) 0)
                .putInt(0).put("POSITION-GPS".getBytes());
        return java.nio.ByteBuffer.allocate(jpeg.length + exif.capacity() + 4).put(jpeg, 0, 2).putShort((short) 0xFFE1)
                .putShort((short) (exif.capacity() + 2)).put(exif.array()).put(jpeg, 2, jpeg.length - 2).array();
    }

    /** En-tête PNG de quelques octets annonçant 60 000 x 60 000 pixels. */
    private static byte[] hugePng() {
        var header = java.nio.ByteBuffer.allocate(17).put("IHDR".getBytes()).putInt(60000).putInt(60000).put(new byte[] {8, 2, 0, 0, 0}).array();
        var crc = new java.util.zip.CRC32();
        crc.update(header);
        return java.nio.ByteBuffer.allocate(33).put(new byte[] {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10}).putInt(13).put(header).putInt((int) crc.getValue()).array();
    }

    private Reply upload(String method, String path, User as, byte[] data, Map<String, String> fields) {
        var out = new java.io.ByteArrayOutputStream();
        fields.forEach((k, v) -> out.writeBytes(("--sep\r\nContent-Disposition: form-data; name=\"" + k + "\"\r\n\r\n" + v + "\r\n").getBytes()));
        out.writeBytes("--sep\r\nContent-Disposition: form-data; name=\"file\"; filename=\"../../x.html\"\r\nContent-Type: text/html\r\n\r\n".getBytes());
        out.writeBytes(data);
        out.writeBytes("\r\n--sep--\r\n".getBytes());
        return exchange(HttpRequest.newBuilder(uri(path)).header("Content-Type", "multipart/form-data; boundary=sep")
                .method(method, HttpRequest.BodyPublishers.ofByteArray(out.toByteArray())), as, method + " " + path);
    }

    private HttpResponse<byte[]> download(String file, User as) {
        var b = HttpRequest.newBuilder(uri("/files/" + file));
        if (as != null) b.header("Authorization", "Bearer " + as.token());
        try {
            return http.send(b.build(), HttpResponse.BodyHandlers.ofByteArray());
        } catch (java.io.IOException | InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    private URI uri(String path) { return URI.create("http://localhost:" + port + "/api/v1" + path); }

    private Reply get(String path, User as) { return send("GET", path, as, null); }
    private Reply post(String path, User as, Object body) { return send("POST", path, as, body); }
    private Reply put(String path, User as, Object body) { return send("PUT", path, as, body); }

    private Reply send(String method, String path, User as, Object body) {
        return exchange(HttpRequest.newBuilder(uri(path)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))), as, method + " " + path);
    }

    private Reply exchange(HttpRequest.Builder b, User as, String what) {
        if (as != null) b.header("Authorization", "Bearer " + as.token());
        try {
            var r = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
            assertThat(r.statusCode()).as(what + " : " + r.body()).isLessThan(500);
            return new Reply(r.statusCode(), r.body().isEmpty() ? null : json.readTree(r.body()));
        } catch (java.io.IOException | InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }
}
