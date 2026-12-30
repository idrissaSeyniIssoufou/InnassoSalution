package com.innasso.api;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import javax.imageio.ImageIO;
import net.coobird.thumbnailator.Thumbnails;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;

/**
 * Contrôle et range les fichiers déposés. Le type est lu dans le contenu, jamais dans le nom.
 * Chaque image est réencodée : cela retire les données cachées, dont la position GPS du téléphone.
 */
@Component
class FileStore {
    enum Kind { AVATAR, PORTFOLIO, DOCUMENT, REQUEST, MESSAGE, DISPUTE }

    private static final Logger log = LoggerFactory.getLogger(FileStore.class);
    private static final long MAX_PIXELS = 30_000_000;

    private final JdbcClient db;
    private final Path dir;
    /** Décoder une grande photo prend beaucoup de mémoire : deux à la fois au plus. */
    private final Semaphore decoding = new Semaphore(2);

    FileStore(JdbcClient db, InnassoProperties props) throws IOException {
        this.db = db;
        this.dir = Files.createDirectories(props.filesDir().toAbsolutePath());
        if (!Files.isWritable(dir)) throw new IllegalStateException("Dossier des fichiers non modifiable : " + dir);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    UUID save(long owner, Kind kind, MultipartFile upload) {
        try {
            var data = upload.getBytes();
            var pdf = kind == Kind.DOCUMENT && startsWith(data, "%PDF-".getBytes(StandardCharsets.US_ASCII));
            if (!pdf) data = cleanImage(data, kind == Kind.DOCUMENT ? 2400 : kind == Kind.AVATAR ? 600 : 1600, kind);
            var id = UUID.randomUUID();
            // Si l'écriture en base échoue ensuite, le fichier ne doit pas rester sur le disque.
            after(id, TransactionSynchronization.STATUS_ROLLED_BACK);
            Files.createDirectories(path(id).getParent());
            Files.write(path(id), data);
            db.sql("INSERT INTO stored_files(id, owner_id, kind, content_type, size_bytes) VALUES (:id, :o, :k, :t, :s)")
                    .param("id", id).param("o", owner).param("k", kind.name())
                    .param("t", pdf ? "application/pdf" : "image/jpeg").param("s", data.length).update();
            return id;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** À appeler une fois retirée la ligne qui référence le fichier. */
    @Transactional(propagation = Propagation.MANDATORY)
    void delete(UUID id) {
        db.sql("DELETE FROM stored_files WHERE id = :id").param("id", id).update();
        after(id, TransactionSynchronization.STATUS_COMMITTED);
    }

    Path path(UUID id) {
        var name = id.toString();
        return dir.resolve(name.substring(0, 2)).resolve(name);
    }

    private void after(UUID id, int wanted) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status != wanted) return;
                try {
                    Files.deleteIfExists(path(id));
                } catch (IOException e) {
                    log.error("Fichier {} à supprimer à la main", id, e);
                }
            }
        });
    }

    private byte[] cleanImage(byte[] data, int maxSide, Kind kind) throws IOException {
        var jpeg = startsWith(data, new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF});
        var png = startsWith(data, new byte[] {(byte) 0x89, 'P', 'N', 'G'});
        if (!jpeg && !png) {
            throw ApiException.invalid(kind == Kind.DOCUMENT ? "Envoyez une photo JPEG ou PNG, ou un PDF." : "Envoyez une photo JPEG ou PNG.");
        }
        decoding.acquireUninterruptibly();
        try {
            int width;
            int height;
            // Dimensions lues avant tout décodage : un petit fichier peut cacher une image gigantesque.
            try (var in = ImageIO.createImageInputStream(new ByteArrayInputStream(data))) {
                var reader = ImageIO.getImageReadersByFormatName(jpeg ? "jpeg" : "png").next();
                try {
                    reader.setInput(in);
                    width = reader.getWidth(0);
                    height = reader.getHeight(0);
                } finally {
                    reader.dispose();
                }
            }
            if ((long) width * height > MAX_PIXELS) throw ApiException.invalid("Photo trop grande. Réduisez-la avant de l'envoyer.");
            var out = new ByteArrayOutputStream();
            var scale = Math.min(1.0, (double) maxSide / Math.max(width, height));
            Thumbnails.of(new ByteArrayInputStream(data)).scale(scale).addFilter(FileStore::onWhite)
                    .outputFormat("jpg").outputQuality(0.85).toOutputStream(out);
            return out.toByteArray();
        } catch (IOException | IllegalArgumentException | IndexOutOfBoundsException e) {
            throw ApiException.invalid("Cette photo est illisible. Essayez avec une autre.");
        } finally {
            decoding.release();
        }
    }

    private static BufferedImage onWhite(BufferedImage image) {
        var flat = new BufferedImage(image.getWidth(), image.getHeight(), BufferedImage.TYPE_INT_RGB);
        var g = flat.createGraphics();
        g.drawImage(image, 0, 0, Color.WHITE, null);
        g.dispose();
        return flat;
    }

    private static boolean startsWith(byte[] data, byte[] prefix) {
        return data.length > prefix.length && java.util.Arrays.equals(data, 0, prefix.length, prefix, 0, prefix.length);
    }
}
