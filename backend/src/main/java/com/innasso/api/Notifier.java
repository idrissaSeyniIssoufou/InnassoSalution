package com.innasso.api;

import java.security.Principal;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Notifications dans l'application. L'envoi push et SMS viendra s'y brancher. */
@RestController
@RequestMapping("/api/v1/notifications")
class Notifier {
    record Notification(long id, String type, String title, String body, boolean isRead, OffsetDateTime createdAt) {}

    private final JdbcClient db;

    Notifier(JdbcClient db) { this.db = db; }

    void notify(long userId, String type, String title, String body) {
        db.sql("INSERT INTO notifications(user_id, type, title, body, channel) VALUES (:u, :t, :title, :body, 'IN_APP')")
                .param("u", userId).param("t", type).param("title", title).param("body", body).update();
    }

    @GetMapping
    List<Notification> list(Principal me) {
        return db.sql("SELECT id, type, title, body, is_read, created_at FROM notifications WHERE user_id = :me ORDER BY id DESC LIMIT 50")
                .param("me", Long.valueOf(me.getName())).query(Notification.class).list();
    }

    @PostMapping("/read")
    void markRead(Principal me) {
        db.sql("UPDATE notifications SET is_read = TRUE WHERE user_id = :me AND NOT is_read")
                .param("me", Long.valueOf(me.getName())).update();
    }
}
