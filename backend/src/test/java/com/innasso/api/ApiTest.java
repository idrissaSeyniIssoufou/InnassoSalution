package com.innasso.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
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
    private final HttpClient http = HttpClient.newHttpClient();
    private final JsonMapper json = JsonMapper.shared();
    private User admin;

    @BeforeEach
    void admin() {
        db.sql("DELETE FROM login_codes").update();
        admin = login(ADMIN, null);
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
        var near = provider("NOUNOU", 13.520, 2.110, true);
        var other = provider("NOUNOU", 13.560, 2.110, true); // environ 4,4 km plus loin
        var all = get("/providers?category=NOUNOU&lat=13.52&lng=2.11", null).body();
        assertThat(all.get(0).get("id").asLong()).isEqualTo(near.id());
        assertThat(all.get(1).get("distanceKm").asDouble()).isBetween(4.0, 5.0);
        var close = get("/providers?category=NOUNOU&lat=13.52&lng=2.11&maxKm=2", null).body();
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
        if (approved) assertThat(post("/admin/providers/" + pro.id() + "/verification", admin, Map.of("approved", true)).status()).isEqualTo(200);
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

    private Reply get(String path, User as) { return send("GET", path, as, null); }
    private Reply post(String path, User as, Object body) { return send("POST", path, as, body); }
    private Reply put(String path, User as, Object body) { return send("PUT", path, as, body); }

    private Reply send(String method, String path, User as, Object body) {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1" + path)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (as != null) b.header("Authorization", "Bearer " + as.token());
        try {
            var r = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
            assertThat(r.statusCode()).as(method + " " + path + " : " + r.body()).isLessThan(500);
            return new Reply(r.statusCode(), r.body().isEmpty() ? null : json.readTree(r.body()));
        } catch (java.io.IOException | InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }
}
