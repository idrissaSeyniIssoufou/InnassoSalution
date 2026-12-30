package com.innasso.api;

import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/** À implémenter pour la passerelle SMS retenue. Sans implémentation active, l'API refuse de démarrer. */
public interface SmsSender {
    void send(String phone, String text);

    @Component
    @ConditionalOnProperty(name = "innasso.sms", havingValue = "log")
    class LogSmsSender implements SmsSender {
        @Override
        public void send(String phone, String text) {
            LoggerFactory.getLogger(LogSmsSender.class).info("SMS (développement) à {} : {}", phone, text);
        }
    }
}
