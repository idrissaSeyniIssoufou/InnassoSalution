package com.innasso.api;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class InnassoApplication {
    public static void main(String[] args) {
        SpringApplication.run(InnassoApplication.class, args);
    }
}
