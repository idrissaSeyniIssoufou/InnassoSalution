package com.innasso.api;

import com.innasso.api.FileController.PortfolioItem;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Recherche et fiche publique (C02, C03) ; profil, forfaits et horaires du prestataire (P01, P04). */
@RestController
@RequestMapping("/api/v1")
class ProviderController {
    record Card(long id, String firstName, String lastName, String headline, String district, String city,
                double averageRating, int reviewsCount, Long hourlyRate, Double distanceKm, boolean availableToday, UUID avatarFileId) {}

    record Details(long id, String firstName, String lastName, String headline, String bio, Integer experienceYears,
                   Long hourlyRate, String district, String city, double averageRating, int reviewsCount,
                   UUID avatarFileId, List<String> categories, List<ServicePackage> packages, List<Slot> availability,
                   List<PortfolioItem> portfolio, List<ReviewView> reviews) {}
    private record Head(long id, String firstName, String lastName, String headline, String bio, Integer experienceYears,
                        Long hourlyRate, String district, String city, double averageRating, int reviewsCount, UUID avatarFileId) {}

    record ServicePackage(long id, String category, String name, long price, int durationMinutes) {}
    record ReviewView(String firstName, int rating, String comment, OffsetDateTime createdAt) {}
    record Slot(@Min(1) @Max(7) int weekday, @NotNull LocalTime startTime, @NotNull LocalTime endTime) {}

    record Profile(String headline, String bio, Integer experienceYears, Long hourlyRate, String interventionZone,
                   int interventionRadiusKm, String verificationLevel, String verificationStatus, String rejectionReason,
                   boolean acceptsNewRequests, List<String> categories, List<ServicePackage> packages, List<Slot> availability,
                   List<PortfolioItem> portfolio, BigDecimal commissionRate) {}
    private record ProfileRow(String headline, String bio, Integer experienceYears, Long hourlyRate, String interventionZone,
                              int interventionRadiusKm, String verificationLevel, String verificationStatus,
                              String rejectionReason, boolean acceptsNewRequests) {}

    record ProfileUpdate(@NotBlank @Size(max = 200) String headline, @Size(max = 2000) String bio,
                         @Min(0) @Max(80) Integer experienceYears, @Min(0) @Max(999_999_999) Long hourlyRate,
                         @Size(max = 500) String interventionZone, @NotNull @Min(1) @Max(100) Integer interventionRadiusKm,
                         @NotNull Boolean acceptsNewRequests, @NotEmpty Set<@NotBlank String> categories) {}
    record PackageCreate(@NotBlank String category, @NotBlank @Size(max = 150) String name,
                         @NotNull @Positive @Max(999_999_999) Long price, @NotNull @Min(15) @Max(1440) Integer durationMinutes) {}
    record Week(@NotNull @Size(max = 28) List<@Valid @NotNull Slot> slots) {}

    private final JdbcClient db;
    private final InnassoProperties props;

    ProviderController(JdbcClient db, InnassoProperties props) {
        this.db = db;
        this.props = props;
    }

    @GetMapping("/providers")
    List<Card> search(@RequestParam(required = false) String category, @RequestParam(required = false) String q,
                      @RequestParam(required = false) Double lat, @RequestParam(required = false) Double lng,
                      @RequestParam(required = false) Double maxKm, @RequestParam(required = false) Double minRating,
                      @RequestParam(defaultValue = "false") boolean availableToday,
                      @RequestParam(defaultValue = "0") int page) {
        if ((lat == null) != (lng == null)) throw ApiException.invalid("Position incomplète.");
        if (lat != null && (Math.abs(lat) > 90 || Math.abs(lng) > 180)) throw ApiException.invalid("Position incorrecte.");
        if (maxKm != null && lat == null) throw ApiException.invalid("Indiquez une position pour filtrer par distance.");
        if (page < 0 || page > 1000) throw ApiException.invalid("Page incorrecte.");
        return db.sql("""
                SELECT * FROM (
                  SELECT u.id, u.first_name, u.last_name, p.headline, u.district, u.city, p.average_rating, p.reviews_count, p.hourly_rate,
                         round((ST_Distance(u.location, ST_SetSRID(ST_MakePoint(cast(:lng AS float8), cast(:lat AS float8)), 4326)::geography) / 1000)::numeric, 1) AS distance_km,
                         EXISTS (SELECT 1 FROM provider_availability a WHERE a.provider_id = u.id AND a.is_available AND a.weekday = :today) AS available_today, u.avatar_file_id
                  FROM users u JOIN provider_profiles p ON p.user_id = u.id
                  WHERE u.status = 'ACTIVE' AND p.verification_status = 'APPROVED' AND p.accepts_new_requests
                    AND (cast(:category AS text) IS NULL OR EXISTS (
                          SELECT 1 FROM provider_categories pc JOIN service_categories c ON c.id = pc.category_id
                          WHERE pc.provider_id = u.id AND c.code = :category))
                    AND (cast(:q AS text) IS NULL OR strpos(lower(u.first_name || ' ' || u.last_name || ' ' || coalesce(p.headline, '')), lower(:q)) > 0)
                    AND (cast(:minRating AS numeric) IS NULL OR p.average_rating >= :minRating)
                    AND (cast(:maxKm AS float8) IS NULL OR ST_DWithin(u.location,
                          ST_SetSRID(ST_MakePoint(cast(:lng AS float8), cast(:lat AS float8)), 4326)::geography, cast(:maxKm AS float8) * 1000))
                ) s
                WHERE NOT :availableToday OR available_today
                ORDER BY distance_km NULLS LAST, average_rating DESC, id
                LIMIT 20 OFFSET :offset""")
                .param("lat", lat).param("lng", lng).param("today", LocalDate.now(props.zone()).getDayOfWeek().getValue())
                .param("category", category).param("q", q == null || q.isBlank() ? null : q.strip())
                .param("minRating", minRating).param("maxKm", maxKm)
                .param("availableToday", availableToday).param("offset", page * 20)
                .query(Card.class).list();
    }

    @GetMapping("/providers/{id}")
    Details details(@PathVariable long id) {
        var h = db.sql("""
                SELECT u.id, u.first_name, u.last_name, p.headline, p.bio, p.experience_years, p.hourly_rate, u.district, u.city,
                       p.average_rating, p.reviews_count, u.avatar_file_id
                FROM users u JOIN provider_profiles p ON p.user_id = u.id
                WHERE u.id = :id AND u.status = 'ACTIVE' AND p.verification_status = 'APPROVED'""")
                .param("id", id).query(Head.class).optional().orElseThrow(() -> ApiException.notFound("Prestataire introuvable."));
        var reviews = db.sql("""
                SELECT u.first_name, r.rating, r.comment, r.created_at FROM reviews r JOIN users u ON u.id = r.client_id
                WHERE r.provider_id = :id AND r.is_visible ORDER BY r.id DESC LIMIT 20""")
                .param("id", id).query(ReviewView.class).list();
        return new Details(h.id(), h.firstName(), h.lastName(), h.headline(), h.bio(), h.experienceYears(), h.hourlyRate(),
                h.district(), h.city(), h.averageRating(), h.reviewsCount(), h.avatarFileId(), categories(id), packages(id), slots(id),
                portfolio(id), reviews);
    }

    @GetMapping("/me/provider")
    Profile profile(Principal me) {
        var id = Long.parseLong(me.getName());
        var p = db.sql("""
                SELECT headline, bio, experience_years, hourly_rate, intervention_zone, intervention_radius_km,
                       verification_level, verification_status, rejection_reason, accepts_new_requests
                FROM provider_profiles WHERE user_id = :id""")
                .param("id", id).query(ProfileRow.class).optional().orElseThrow(() -> ApiException.notFound("Profil à créer."));
        return new Profile(p.headline(), p.bio(), p.experienceYears(), p.hourlyRate(), p.interventionZone(), p.interventionRadiusKm(),
                p.verificationLevel(), p.verificationStatus(), p.rejectionReason(), p.acceptsNewRequests(),
                categories(id), packages(id), slots(id), portfolio(id),
                new BigDecimal(db.sql("SELECT value FROM platform_settings WHERE setting_key = 'commission_rate'").query(String.class).single()));
    }

    @PutMapping("/me/provider")
    @Transactional
    Profile saveProfile(Principal me, @Valid @RequestBody ProfileUpdate p) {
        var id = Long.parseLong(me.getName());
        var found = db.sql("SELECT count(*) FROM service_categories WHERE code IN (:codes) AND parent_id IS NOT NULL AND is_active")
                .param("codes", p.categories()).query(Integer.class).single();
        if (found != p.categories().size()) throw ApiException.invalid("Métier inconnu.");

        db.sql("INSERT INTO wallets(provider_id) VALUES (:id) ON CONFLICT DO NOTHING").param("id", id).update();
        db.sql("""
                INSERT INTO provider_profiles(user_id, headline, bio, experience_years, hourly_rate, intervention_zone, intervention_radius_km, accepts_new_requests)
                VALUES (:id, :headline, :bio, :years, :rate, :zone, :radius, :accepts)
                ON CONFLICT (user_id) DO UPDATE SET headline = excluded.headline, bio = excluded.bio, experience_years = excluded.experience_years,
                  hourly_rate = excluded.hourly_rate, intervention_zone = excluded.intervention_zone,
                  intervention_radius_km = excluded.intervention_radius_km, accepts_new_requests = excluded.accepts_new_requests, updated_at = now()""")
                .param("id", id).param("headline", p.headline().strip()).param("bio", p.bio()).param("years", p.experienceYears())
                .param("rate", p.hourlyRate()).param("zone", p.interventionZone()).param("radius", p.interventionRadiusKm())
                .param("accepts", p.acceptsNewRequests()).update();

        var before = new HashSet<>(categories(id));
        db.sql("DELETE FROM provider_categories WHERE provider_id = :id").param("id", id).update();
        db.sql("INSERT INTO provider_categories SELECT :id, id FROM service_categories WHERE code IN (:codes)")
                .param("id", id).param("codes", p.categories()).update();
        db.sql("""
                UPDATE service_packages SET is_active = FALSE
                WHERE provider_id = :id AND category_id NOT IN (SELECT category_id FROM provider_categories WHERE provider_id = :id)""")
                .param("id", id).update();
        // Un métier ajouté, ou un dossier refusé puis corrigé, repasse devant l'équipe de vérification.
        db.sql("""
                UPDATE provider_profiles SET
                  verification_level = (SELECT CASE WHEN bool_or(c.verification_level = 'PROFESSIONAL') THEN 'PROFESSIONAL'
                                                    WHEN bool_or(c.verification_level = 'ENHANCED') THEN 'ENHANCED' ELSE 'STANDARD' END
                                        FROM provider_categories pc JOIN service_categories c ON c.id = pc.category_id WHERE pc.provider_id = :id),
                  verification_status = CASE WHEN :added OR verification_status = 'REJECTED' THEN 'PENDING' ELSE verification_status END
                WHERE user_id = :id""")
                .param("id", id).param("added", !before.containsAll(p.categories())).update();
        return profile(me);
    }

    @PostMapping("/me/provider/packages")
    @ResponseStatus(HttpStatus.CREATED)
    ServicePackage addPackage(Principal me, @Valid @RequestBody PackageCreate p) {
        var id = db.sql("""
                INSERT INTO service_packages(provider_id, category_id, name, price, duration_minutes)
                SELECT pc.provider_id, pc.category_id, :name, :price, :minutes
                FROM provider_categories pc JOIN service_categories c ON c.id = pc.category_id
                WHERE pc.provider_id = :me AND c.code = :category RETURNING id""")
                .param("name", p.name().strip()).param("price", p.price()).param("minutes", p.durationMinutes())
                .param("me", Long.valueOf(me.getName())).param("category", p.category())
                .query(Long.class).optional().orElseThrow(() -> ApiException.invalid("Ce métier n'est pas dans votre profil."));
        return new ServicePackage(id, p.category(), p.name().strip(), p.price(), p.durationMinutes());
    }

    @DeleteMapping("/me/provider/packages/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void removePackage(Principal me, @PathVariable long id) {
        // Désactivé et non supprimé : des missions passées peuvent s'y référer.
        if (db.sql("UPDATE service_packages SET is_active = FALSE WHERE id = :id AND provider_id = :me AND is_active")
                .param("id", id).param("me", Long.valueOf(me.getName())).update() == 0) {
            throw ApiException.notFound("Forfait introuvable.");
        }
    }

    @PutMapping("/me/provider/availability")
    @Transactional
    List<Slot> saveWeek(Principal me, @Valid @RequestBody Week week) {
        var id = Long.parseLong(me.getName());
        var slots = week.slots();
        for (var a : slots) {
            if (!a.endTime().isAfter(a.startTime())) throw ApiException.invalid("L'heure de fermeture doit suivre l'ouverture.");
            for (var b : slots) {
                if (a != b && a.weekday() == b.weekday() && a.startTime().isBefore(b.endTime()) && b.startTime().isBefore(a.endTime())) {
                    throw ApiException.invalid("Deux horaires se chevauchent.");
                }
            }
        }
        db.sql("DELETE FROM provider_availability WHERE provider_id = :id").param("id", id).update();
        for (var s : slots) {
            db.sql("INSERT INTO provider_availability(provider_id, weekday, start_time, end_time) VALUES (:id, :d, :s, :e)")
                    .param("id", id).param("d", s.weekday()).param("s", s.startTime()).param("e", s.endTime()).update();
        }
        return slots(id);
    }

    private List<String> categories(long id) {
        return db.sql("SELECT c.code FROM provider_categories pc JOIN service_categories c ON c.id = pc.category_id WHERE pc.provider_id = :id ORDER BY c.code")
                .param("id", id).query(String.class).list();
    }

    private List<ServicePackage> packages(long id) {
        return db.sql("""
                SELECT s.id, c.code AS category, s.name, s.price, s.duration_minutes
                FROM service_packages s JOIN service_categories c ON c.id = s.category_id
                WHERE s.provider_id = :id AND s.is_active ORDER BY s.id""").param("id", id).query(ServicePackage.class).list();
    }

    private List<PortfolioItem> portfolio(long id) {
        return db.sql("SELECT id, file_id, caption FROM provider_portfolio WHERE provider_id = :id ORDER BY id DESC")
                .param("id", id).query(PortfolioItem.class).list();
    }

    private List<Slot> slots(long id) {
        return db.sql("SELECT weekday, start_time, end_time FROM provider_availability WHERE provider_id = :id AND is_available ORDER BY weekday, start_time")
                .param("id", id).query(Slot.class).list();
    }
}
