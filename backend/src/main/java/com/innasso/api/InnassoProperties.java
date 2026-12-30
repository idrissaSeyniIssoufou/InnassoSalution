package com.innasso.api;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.nio.file.Path;
import java.time.ZoneId;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("innasso")
public record InnassoProperties(
        @NotNull @Size(min = 32) String jwtSecret,
        @Min(1) int tokenDays,
        @NotNull Path filesDir,
        String sms,
        String adminPhone,
        List<String> webOrigins,
        @NotNull ZoneId zone) {
}
