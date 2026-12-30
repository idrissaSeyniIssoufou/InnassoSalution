package com.innasso.api;

import java.security.Principal;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** Dépôt et lecture des photos et des justificatifs (C04, C07, C11, P02, P03). */
@RestController
@RequestMapping("/api/v1")
class FileController {
    enum DocumentType { ID_CARD, PROOF_OF_ADDRESS, DIPLOMA, CERTIFICATE, REFERENCE }

    record FileRef(UUID fileId) {}
    record PortfolioItem(long id, UUID fileId, String caption) {}
    record Document(long id, UUID fileId, String documentType, String contentType, String status, String rejectionReason, OffsetDateTime submittedAt) {}
    private record Stored(UUID id, long ownerId, String kind, String contentType) {}
    private record Reader(long id, String role) {}

    static final String DOCUMENTS = """
            SELECT d.id, d.file_id, d.document_type, f.content_type, d.status, d.rejection_reason, d.submitted_at
            FROM provider_documents d JOIN stored_files f ON f.id = d.file_id WHERE d.provider_id = :p ORDER BY d.id""";

    private final JdbcClient db;
    private final FileStore store;
    private final Notifier notifier;

    FileController(JdbcClient db, FileStore store, Notifier notifier) {
        this.db = db;
        this.store = store;
        this.notifier = notifier;
    }

    // --- Lecture ------------------------------------------------------------

    /** Portraits et réalisations sont publics. Pour le reste, un fichier interdit répond comme un fichier inexistant. */
    @GetMapping("/files/{id}")
    @Transactional
    ResponseEntity<Resource> read(Principal me, @PathVariable UUID id) {
        var f = db.sql("SELECT id, owner_id, kind, content_type FROM stored_files WHERE id = :id").param("id", id)
                .query(Stored.class).optional().orElseThrow(FileController::missing);
        var isPublic = f.kind().equals("AVATAR") || f.kind().equals("PORTFOLIO");
        if (!isPublic) {
            if (me == null) throw missing();
            var reader = db.sql("SELECT id, role FROM users WHERE id = :id").param("id", id(me)).query(Reader.class).single();
            if (!mayRead(reader, f)) throw missing();
            if (f.kind().equals("DOCUMENT") && reader.id() != f.ownerId()) {
                db.sql("INSERT INTO audit_logs(user_id, action, entity_type, new_values) VALUES (:u, 'DOCUMENT_VIEWED', 'stored_files', jsonb_build_object('file', cast(:f AS text), 'owner', cast(:o AS bigint)))")
                        .param("u", reader.id()).param("f", id.toString()).param("o", f.ownerId()).update();
            }
        }
        var file = new FileSystemResource(store.path(id));
        if (!file.exists()) throw missing();
        var pdf = f.contentType().equals("application/pdf");
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(f.contentType()))
                .cacheControl(isPublic ? CacheControl.maxAge(Duration.ofDays(30)).cachePublic() : CacheControl.noStore())
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        (pdf ? ContentDisposition.attachment() : ContentDisposition.inline()).filename(id + (pdf ? ".pdf" : ".jpg")).build().toString())
                .body(file);
    }

    private boolean mayRead(Reader me, Stored f) {
        if (me.id() == f.ownerId()) return true;
        var admin = me.role().equals("ADMIN");
        return switch (f.kind()) {
            case "DOCUMENT", "DISPUTE" -> admin;
            case "MESSAGE" -> db.sql("SELECT count(*) FROM messages WHERE image_file_id = :f AND (recipient_id = :me OR (:admin AND booking_id IN (SELECT booking_id FROM disputes)))")
                    .param("f", f.id()).param("me", me.id()).param("admin", admin).query(Integer.class).single() > 0; // l'administration, en cas de litige seulement
            case "REQUEST" -> admin || seesRequest(me.id(),
                    db.sql("SELECT request_id FROM request_attachments WHERE file_id = :f").param("f", f.id()).query(Long.class).single());
            default -> false;
        };
    }

    /** Client de la demande, prestataire à qui elle est ouverte, ou prestataire dont le devis n'est pas écarté. */
    private boolean seesRequest(long me, long request) {
        return db.sql("SELECT (SELECT count(*) FROM service_requests WHERE id = :id AND client_id = :me)"
                        + " + (SELECT count(*) FROM quotes WHERE request_id = :id AND provider_id = :me AND status IN ('PENDING','ACCEPTED'))"
                        + " + (SELECT count(*) " + RequestController.VISIBLE + " AND r.id = :id)")
                .param("id", request).param("me", me).query(Integer.class).single() > 0;
    }

    @GetMapping("/requests/{id}/photos")
    List<UUID> requestPhotos(Principal me, @PathVariable long id) {
        if (!seesRequest(id(me), id)) throw ApiException.notFound("Demande introuvable.");
        return db.sql("SELECT file_id FROM request_attachments WHERE request_id = :id ORDER BY id").param("id", id).query(UUID.class).list();
    }

    // --- Dépôt --------------------------------------------------------------

    @PutMapping("/me/avatar")
    @Transactional
    FileRef avatar(Principal me, @RequestParam MultipartFile file) {
        var old = db.sql("SELECT avatar_file_id FROM users WHERE id = :me FOR UPDATE").param("me", id(me)).query(FileRefRow.class).single();
        var fileId = store.save(id(me), FileStore.Kind.AVATAR, file);
        db.sql("UPDATE users SET avatar_file_id = :f, updated_at = now() WHERE id = :me").param("f", fileId).param("me", id(me)).update();
        if (old.avatarFileId() != null) store.delete(old.avatarFileId());
        return new FileRef(fileId);
    }
    private record FileRefRow(UUID avatarFileId) {}

    @PostMapping("/requests/{id}/photos")
    @PreAuthorize("hasRole('CLIENT')")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    FileRef requestPhoto(Principal me, @PathVariable long id, @RequestParam MultipartFile file) {
        var status = db.sql("SELECT status FROM service_requests WHERE id = :id AND client_id = :me FOR UPDATE")
                .param("id", id).param("me", id(me)).query(String.class).optional().orElseThrow(() -> ApiException.notFound("Demande introuvable."));
        if (!List.of("PUBLISHED", "QUOTED").contains(status)) throw ApiException.conflict("Cette demande est déjà close.");
        limit("request_attachments", "request_id", id, 5);
        var fileId = store.save(id(me), FileStore.Kind.REQUEST, file);
        db.sql("INSERT INTO request_attachments(request_id, file_id) VALUES (:r, :f)").param("r", id).param("f", fileId).update();
        return new FileRef(fileId);
    }

    @PostMapping("/bookings/{id}/messages/photo")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    FileRef messagePhoto(Principal me, @PathVariable long id, @RequestParam MultipartFile file) {
        var b = BookingController.lock(db, id(me), id);
        var fileId = store.save(id(me), FileStore.Kind.MESSAGE, file);
        db.sql("INSERT INTO messages(sender_id, recipient_id, booking_id, image_file_id) VALUES (:me, :to, :b, :f)")
                .param("me", id(me)).param("to", b.other(id(me))).param("b", id).param("f", fileId).update();
        notifier.notify(b.other(id(me)), "MESSAGE", "Nouvelle photo", "Au sujet de « " + b.title() + " ».");
        return new FileRef(fileId);
    }

    @PostMapping("/disputes/{id}/photos")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    FileRef disputePhoto(Principal me, @PathVariable long id, @RequestParam MultipartFile file) {
        db.sql("SELECT id FROM disputes WHERE id = :id AND opened_by = :me AND status IN ('OPEN','UNDER_REVIEW') FOR UPDATE")
                .param("id", id).param("me", id(me)).query(Long.class).optional().orElseThrow(() -> ApiException.notFound("Signalement introuvable ou clos."));
        limit("dispute_attachments", "dispute_id", id, 5);
        var fileId = store.save(id(me), FileStore.Kind.DISPUTE, file);
        db.sql("INSERT INTO dispute_attachments(dispute_id, file_id) VALUES (:d, :f)").param("d", id).param("f", fileId).update();
        return new FileRef(fileId);
    }

    @PostMapping("/me/provider/portfolio")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    PortfolioItem addWork(Principal me, @RequestParam MultipartFile file, @RequestParam(required = false) String caption) {
        if (caption != null && caption.length() > 255) throw ApiException.invalid("Légende trop longue.");
        lockProfile(me);
        limit("provider_portfolio", "provider_id", id(me), 20);
        var fileId = store.save(id(me), FileStore.Kind.PORTFOLIO, file);
        return db.sql("INSERT INTO provider_portfolio(provider_id, file_id, caption) VALUES (:me, :f, :c) RETURNING id, file_id, caption")
                .param("me", id(me)).param("f", fileId).param("c", caption).query(PortfolioItem.class).single();
    }

    @DeleteMapping("/me/provider/portfolio/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void removeWork(Principal me, @PathVariable long id) {
        store.delete(db.sql("DELETE FROM provider_portfolio WHERE id = :id AND provider_id = :me RETURNING file_id")
                .param("id", id).param("me", id(me)).query(UUID.class).optional().orElseThrow(() -> ApiException.notFound("Photo introuvable.")));
    }

    @GetMapping("/me/provider/documents")
    List<Document> documents(Principal me) {
        return db.sql(DOCUMENTS).param("p", id(me)).query(Document.class).list();
    }

    @PostMapping("/me/provider/documents")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    FileRef addDocument(Principal me, @RequestParam DocumentType type, @RequestParam boolean consent, @RequestParam MultipartFile file) {
        if (!consent) throw ApiException.invalid("Votre accord est nécessaire pour conserver ce document.");
        lockProfile(me);
        limit("provider_documents", "provider_id", id(me), 15);
        var fileId = store.save(id(me), FileStore.Kind.DOCUMENT, file);
        db.sql("INSERT INTO provider_documents(provider_id, document_type, file_id) VALUES (:me, :t, :f)")
                .param("me", id(me)).param("t", type.name()).param("f", fileId).update();
        // Un dossier refusé puis complété repasse devant l'équipe.
        db.sql("""
                UPDATE provider_profiles SET documents_consent_at = coalesce(documents_consent_at, now()),
                  verification_status = CASE WHEN verification_status = 'REJECTED' THEN 'PENDING' ELSE verification_status END WHERE user_id = :me""")
                .param("me", id(me)).update();
        return new FileRef(fileId);
    }

    /** Un document déjà validé reste : il justifie la vérification du compte. */
    @DeleteMapping("/me/provider/documents/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void removeDocument(Principal me, @PathVariable long id) {
        lockProfile(me);
        store.delete(db.sql("DELETE FROM provider_documents WHERE id = :id AND provider_id = :me AND status <> 'APPROVED' RETURNING file_id")
                .param("id", id).param("me", id(me)).query(UUID.class).optional()
                .orElseThrow(() -> ApiException.notFound("Document introuvable ou déjà validé.")));
    }

    private void lockProfile(Principal me) {
        db.sql("SELECT id FROM provider_profiles WHERE user_id = :me FOR UPDATE").param("me", id(me)).query(Long.class).optional()
                .orElseThrow(() -> ApiException.conflict("Créez d'abord votre profil."));
    }

    /** table et column viennent toujours du code ci-dessus, jamais de l'utilisateur. */
    private void limit(String table, String column, long id, int max) {
        if (db.sql("SELECT count(*) FROM " + table + " WHERE " + column + " = :id").param("id", id).query(Integer.class).single() >= max) {
            throw ApiException.conflict("Vous avez atteint la limite de " + max + " fichiers.");
        }
    }

    private static ApiException missing() { return ApiException.notFound("Fichier introuvable."); }
    private static long id(Principal me) { return Long.parseLong(me.getName()); }
}
