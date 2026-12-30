-- Fichiers déposés. Le contenu est sur le disque ; la base garde l'identité, le propriétaire et l'usage.
CREATE TABLE stored_files (
    id           UUID PRIMARY KEY,
    owner_id     BIGINT      NOT NULL REFERENCES users(id),
    kind         VARCHAR(20) NOT NULL CHECK (kind IN ('AVATAR','PORTFOLIO','DOCUMENT','REQUEST','MESSAGE','DISPUTE')),
    content_type VARCHAR(50) NOT NULL,
    size_bytes   BIGINT      NOT NULL CHECK (size_bytes > 0),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_stored_files_owner ON stored_files(owner_id);

-- Les adresses libres (*_url), jamais utilisées, deviennent des références contrôlées.
ALTER TABLE users DROP COLUMN avatar_url, ADD COLUMN avatar_file_id UUID UNIQUE REFERENCES stored_files(id);
ALTER TABLE provider_documents DROP COLUMN file_url, ADD COLUMN file_id UUID NOT NULL UNIQUE REFERENCES stored_files(id);
ALTER TABLE provider_portfolio DROP COLUMN image_url, ADD COLUMN file_id UUID NOT NULL UNIQUE REFERENCES stored_files(id);
ALTER TABLE request_attachments DROP COLUMN file_url, DROP COLUMN file_type, ADD COLUMN file_id UUID NOT NULL UNIQUE REFERENCES stored_files(id);
ALTER TABLE messages DROP COLUMN image_url, ADD COLUMN image_file_id UUID UNIQUE REFERENCES stored_files(id),
    ADD CHECK (content IS NOT NULL OR image_file_id IS NOT NULL);

CREATE TABLE dispute_attachments (
    id         BIGSERIAL PRIMARY KEY,
    dispute_id BIGINT      NOT NULL REFERENCES disputes(id),
    file_id    UUID        NOT NULL UNIQUE REFERENCES stored_files(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dispute_attachments_dispute ON dispute_attachments(dispute_id);

-- Date de l'accord du prestataire pour la conservation de ses justificatifs.
ALTER TABLE provider_profiles ADD COLUMN documents_consent_at TIMESTAMPTZ;
