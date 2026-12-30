package com.innasso.api;

import org.springframework.http.HttpStatus;

/** Refus métier, avec un message en français destiné à l'utilisateur. */
public class ApiException extends RuntimeException {
    final HttpStatus status;

    private ApiException(HttpStatus status, String message) {
        super(message);
        this.status = status;
    }

    static ApiException invalid(String message) { return new ApiException(HttpStatus.BAD_REQUEST, message); }
    static ApiException forbidden(String message) { return new ApiException(HttpStatus.FORBIDDEN, message); }
    static ApiException notFound(String message) { return new ApiException(HttpStatus.NOT_FOUND, message); }
    static ApiException conflict(String message) { return new ApiException(HttpStatus.CONFLICT, message); }
    static ApiException tooMany(String message) { return new ApiException(HttpStatus.TOO_MANY_REQUESTS, message); }
}
