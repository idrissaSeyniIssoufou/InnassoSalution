-- Schéma InnassoSolution, dérivé du MLD (cahier des charges v1.1, section 11.2).
-- Écarts voulus par rapport au MLD : voir backend/README.md.
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Domaine 1 : comptes, catalogue, prestataires ------------------------------

CREATE TABLE users (
    id             BIGSERIAL PRIMARY KEY,
    phone          VARCHAR(20)  NOT NULL UNIQUE,
    email          VARCHAR(150),
    first_name     VARCHAR(100) NOT NULL,
    last_name      VARCHAR(100) NOT NULL,
    role           VARCHAR(20)  NOT NULL CHECK (role IN ('CLIENT','PROVIDER','ADMIN')),
    status         VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','PENDING')),
    avatar_url     TEXT,
    address        TEXT,
    district       VARCHAR(100),
    city           VARCHAR(100),
    latitude       NUMERIC(9,6) CHECK (latitude BETWEEN -90 AND 90),
    longitude      NUMERIC(9,6) CHECK (longitude BETWEEN -180 AND 180),
    location       geography(Point,4326) GENERATED ALWAYS AS
                     (ST_SetSRID(ST_MakePoint(longitude::float8, latitude::float8), 4326)::geography) STORED,
    phone_verified BOOLEAN      NOT NULL DEFAULT FALSE,
    last_login_at  TIMESTAMPTZ,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ
);
CREATE INDEX idx_users_role ON users(role);
CREATE INDEX idx_users_city ON users(city);
CREATE INDEX idx_users_location ON users USING GIST(location);

-- Codes de connexion reçus par SMS. Seule l'empreinte du code est conservée.
CREATE TABLE login_codes (
    id         BIGSERIAL PRIMARY KEY,
    phone      VARCHAR(20) NOT NULL,
    code_hash  VARCHAR(64) NOT NULL,
    attempts   SMALLINT    NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_login_codes_phone ON login_codes(phone, created_at DESC);

CREATE TABLE service_categories (
    id                 BIGSERIAL PRIMARY KEY,
    parent_id          BIGINT REFERENCES service_categories(id),
    code               VARCHAR(50)  NOT NULL UNIQUE,
    name               VARCHAR(150) NOT NULL,
    description        TEXT,
    icon_url           TEXT,
    verification_level VARCHAR(20)  NOT NULL DEFAULT 'STANDARD' CHECK (verification_level IN ('STANDARD','ENHANCED','PROFESSIONAL')),
    sort_order         INT          NOT NULL DEFAULT 0,
    is_active          BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ
);

CREATE TABLE category_fields (
    id          BIGSERIAL PRIMARY KEY,
    category_id BIGINT       NOT NULL REFERENCES service_categories(id),
    label       VARCHAR(150) NOT NULL,
    field_type  VARCHAR(20)  NOT NULL CHECK (field_type IN ('TEXT','NUMBER','DATE','SELECT','BOOLEAN')),
    is_required BOOLEAN      NOT NULL DEFAULT FALSE,
    options     JSONB,
    sort_order  INT          NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CHECK (field_type <> 'SELECT' OR jsonb_typeof(options) = 'array')
);
CREATE INDEX idx_category_fields_category ON category_fields(category_id);

CREATE TABLE provider_profiles (
    id                     BIGSERIAL PRIMARY KEY,
    user_id                BIGINT       NOT NULL UNIQUE REFERENCES users(id),
    headline               VARCHAR(200),
    bio                    TEXT,
    experience_years       SMALLINT     CHECK (experience_years >= 0),
    hourly_rate            NUMERIC(12,0) CHECK (hourly_rate >= 0),
    intervention_zone      TEXT,
    intervention_radius_km SMALLINT     NOT NULL DEFAULT 10 CHECK (intervention_radius_km BETWEEN 1 AND 100),
    verification_level     VARCHAR(20)  NOT NULL DEFAULT 'STANDARD' CHECK (verification_level IN ('STANDARD','ENHANCED','PROFESSIONAL')),
    verification_status    VARCHAR(20)  NOT NULL DEFAULT 'PENDING' CHECK (verification_status IN ('PENDING','APPROVED','REJECTED')),
    rejection_reason       TEXT,
    average_rating         NUMERIC(3,2) NOT NULL DEFAULT 0 CHECK (average_rating BETWEEN 0 AND 5),
    reviews_count          INT          NOT NULL DEFAULT 0,
    accepts_new_requests   BOOLEAN      NOT NULL DEFAULT TRUE,
    is_premium             BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at             TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at             TIMESTAMPTZ
);

-- Un prestataire peut exercer plusieurs métiers.
CREATE TABLE provider_categories (
    provider_id BIGINT NOT NULL REFERENCES users(id),
    category_id BIGINT NOT NULL REFERENCES service_categories(id),
    PRIMARY KEY (provider_id, category_id)
);
CREATE INDEX idx_provider_categories_category ON provider_categories(category_id);

-- Forfaits à prix fixe, réservables sans devis.
CREATE TABLE service_packages (
    id               BIGSERIAL PRIMARY KEY,
    provider_id      BIGINT        NOT NULL,
    category_id      BIGINT        NOT NULL,
    name             VARCHAR(150)  NOT NULL,
    price            NUMERIC(12,0) NOT NULL CHECK (price > 0),
    duration_minutes INT           NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 15 AND 1440),
    is_active        BOOLEAN       NOT NULL DEFAULT TRUE,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
    FOREIGN KEY (provider_id) REFERENCES users(id),
    FOREIGN KEY (category_id) REFERENCES service_categories(id)
);
CREATE INDEX idx_service_packages_provider ON service_packages(provider_id);

CREATE TABLE provider_documents (
    id               BIGSERIAL PRIMARY KEY,
    provider_id      BIGINT      NOT NULL REFERENCES users(id),
    document_type    VARCHAR(30) NOT NULL CHECK (document_type IN ('ID_CARD','PROOF_OF_ADDRESS','DIPLOMA','CERTIFICATE','REFERENCE')),
    file_url         TEXT        NOT NULL,
    status           VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
    rejection_reason TEXT,
    reviewed_by      BIGINT REFERENCES users(id),
    submitted_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    reviewed_at      TIMESTAMPTZ
);
CREATE INDEX idx_provider_documents_provider ON provider_documents(provider_id);

CREATE TABLE provider_portfolio (
    id          BIGSERIAL PRIMARY KEY,
    provider_id BIGINT      NOT NULL REFERENCES users(id),
    image_url   TEXT        NOT NULL,
    caption     VARCHAR(255),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_provider_portfolio_provider ON provider_portfolio(provider_id);

CREATE TABLE provider_availability (
    id           BIGSERIAL PRIMARY KEY,
    provider_id  BIGINT      NOT NULL REFERENCES users(id),
    weekday      SMALLINT    NOT NULL CHECK (weekday BETWEEN 1 AND 7), -- 1 = lundi
    start_time   TIME        NOT NULL,
    end_time     TIME        NOT NULL,
    is_available BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (provider_id, weekday, start_time),
    CHECK (end_time > start_time)
);

-- Domaine 2 : demandes, devis, missions, messagerie -------------------------

CREATE TABLE service_requests (
    id           BIGSERIAL PRIMARY KEY,
    client_id    BIGINT       NOT NULL REFERENCES users(id),
    category_id  BIGINT       NOT NULL REFERENCES service_categories(id),
    title        VARCHAR(200) NOT NULL,
    description  TEXT         NOT NULL,
    service_mode VARCHAR(20)  NOT NULL CHECK (service_mode IN ('AT_HOME','AT_WORKSHOP','REMOTE')),
    address      TEXT,
    district     VARCHAR(100),
    city         VARCHAR(100),
    latitude     NUMERIC(9,6) CHECK (latitude BETWEEN -90 AND 90),
    longitude    NUMERIC(9,6) CHECK (longitude BETWEEN -180 AND 180),
    location     geography(Point,4326) GENERATED ALWAYS AS
                   (ST_SetSRID(ST_MakePoint(longitude::float8, latitude::float8), 4326)::geography) STORED,
    budget_min   NUMERIC(12,0) CHECK (budget_min >= 0),
    budget_max   NUMERIC(12,0) CHECK (budget_max >= budget_min),
    desired_date DATE,
    status       VARCHAR(20)  NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('DRAFT','PUBLISHED','QUOTED','CONFIRMED','CANCELLED','COMPLETED')),
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ
);
CREATE INDEX idx_requests_status ON service_requests(status);
CREATE INDEX idx_requests_category ON service_requests(category_id);
CREATE INDEX idx_requests_client ON service_requests(client_id);
CREATE INDEX idx_requests_location ON service_requests USING GIST(location);

CREATE TABLE request_attachments (
    id         BIGSERIAL PRIMARY KEY,
    request_id BIGINT      NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
    file_url   TEXT        NOT NULL,
    file_type  VARCHAR(50),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_request_attachments_request ON request_attachments(request_id);

CREATE TABLE request_field_values (
    id         BIGSERIAL PRIMARY KEY,
    request_id BIGINT NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
    field_id   BIGINT NOT NULL REFERENCES category_fields(id),
    value      TEXT,
    UNIQUE (request_id, field_id)
);

CREATE TABLE quotes (
    id             BIGSERIAL PRIMARY KEY,
    request_id     BIGINT        NOT NULL REFERENCES service_requests(id),
    provider_id    BIGINT        NOT NULL REFERENCES users(id),
    amount         NUMERIC(12,0) NOT NULL CHECK (amount > 0),
    available_at   TIMESTAMPTZ,
    estimated_days SMALLINT      CHECK (estimated_days >= 0),
    message        TEXT,
    status         VARCHAR(20)   NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','REJECTED','EXPIRED')),
    sent_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    responded_at   TIMESTAMPTZ,
    UNIQUE (request_id, provider_id)
);
CREATE INDEX idx_quotes_provider ON quotes(provider_id);
CREATE UNIQUE INDEX uq_quotes_one_accepted ON quotes(request_id) WHERE status = 'ACCEPTED';

CREATE TABLE bookings (
    id              BIGSERIAL PRIMARY KEY,
    request_id      BIGINT        REFERENCES service_requests(id),
    quote_id        BIGINT UNIQUE REFERENCES quotes(id),
    package_id      BIGINT        REFERENCES service_packages(id),
    client_id       BIGINT        NOT NULL REFERENCES users(id),
    provider_id     BIGINT        NOT NULL REFERENCES users(id),
    title           VARCHAR(200)  NOT NULL,
    service_mode    VARCHAR(20)   NOT NULL CHECK (service_mode IN ('AT_HOME','AT_WORKSHOP','REMOTE')),
    address         TEXT,
    district        VARCHAR(100),
    scheduled_start TIMESTAMPTZ,
    scheduled_end   TIMESTAMPTZ,
    final_amount    NUMERIC(12,0) NOT NULL CHECK (final_amount >= 0),
    status          VARCHAR(20)   NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','IN_PROGRESS','COMPLETED','CANCELLED')),
    cancel_reason   TEXT,
    started_at      TIMESTAMPTZ,
    completed_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ,
    CHECK (client_id <> provider_id),
    CHECK (scheduled_end > scheduled_start),
    CHECK (quote_id IS NULL OR request_id IS NOT NULL),
    -- Deux réservations du même prestataire ne peuvent pas se chevaucher.
    CONSTRAINT ex_bookings_overlap EXCLUDE USING GIST (
        provider_id WITH =, tstzrange(scheduled_start, scheduled_end) WITH &&
    ) WHERE (scheduled_start IS NOT NULL AND scheduled_end IS NOT NULL AND status IN ('SCHEDULED','IN_PROGRESS'))
);
CREATE INDEX idx_bookings_client ON bookings(client_id);
CREATE INDEX idx_bookings_provider ON bookings(provider_id);

CREATE TABLE messages (
    id           BIGSERIAL PRIMARY KEY,
    sender_id    BIGINT      NOT NULL REFERENCES users(id),
    recipient_id BIGINT      NOT NULL REFERENCES users(id),
    request_id   BIGINT      REFERENCES service_requests(id),
    booking_id   BIGINT      REFERENCES bookings(id),
    content      TEXT,
    image_url    TEXT,
    is_read      BOOLEAN     NOT NULL DEFAULT FALSE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (content IS NOT NULL OR image_url IS NOT NULL)
);
CREATE INDEX idx_messages_recipient ON messages(recipient_id, is_read);
CREATE INDEX idx_messages_booking ON messages(booking_id, id);

CREATE TABLE notifications (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT       NOT NULL REFERENCES users(id),
    type       VARCHAR(50)  NOT NULL,
    title      VARCHAR(200) NOT NULL,
    body       TEXT,
    channel    VARCHAR(20)  NOT NULL DEFAULT 'PUSH' CHECK (channel IN ('PUSH','SMS','IN_APP')),
    is_read    BOOLEAN      NOT NULL DEFAULT FALSE,
    sent_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_user ON notifications(user_id, id DESC);

-- Domaine 3 : avis, finance, administration ---------------------------------

CREATE TABLE reviews (
    id           BIGSERIAL PRIMARY KEY,
    booking_id   BIGINT      NOT NULL UNIQUE REFERENCES bookings(id),
    client_id    BIGINT      NOT NULL REFERENCES users(id),
    provider_id  BIGINT      NOT NULL REFERENCES users(id),
    rating       SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment      TEXT,
    is_visible   BOOLEAN     NOT NULL DEFAULT TRUE,
    moderated_by BIGINT      REFERENCES users(id),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_reviews_provider ON reviews(provider_id);

CREATE TABLE favorites (
    id          BIGSERIAL PRIMARY KEY,
    client_id   BIGINT      NOT NULL REFERENCES users(id),
    provider_id BIGINT      NOT NULL REFERENCES users(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (client_id, provider_id)
);

CREATE TABLE transactions (
    id                BIGSERIAL PRIMARY KEY,
    booking_id        BIGINT        NOT NULL REFERENCES bookings(id),
    client_id         BIGINT        NOT NULL REFERENCES users(id),
    provider_id       BIGINT        NOT NULL REFERENCES users(id),
    amount            NUMERIC(12,0) NOT NULL CHECK (amount >= 0),
    commission_rate   NUMERIC(5,2)  NOT NULL CHECK (commission_rate BETWEEN 0 AND 100),
    commission_amount NUMERIC(12,0) NOT NULL CHECK (commission_amount >= 0),
    provider_amount   NUMERIC(12,0) NOT NULL CHECK (provider_amount >= 0),
    payment_method    VARCHAR(20)   NOT NULL CHECK (payment_method IN ('MOBILE_MONEY','CASH')),
    reference         VARCHAR(100)  NOT NULL UNIQUE,
    status            VARCHAR(20)   NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CONFIRMED','FAILED','REFUNDED')),
    paid_at           TIMESTAMPTZ,
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CHECK (amount = commission_amount + provider_amount)
);
CREATE INDEX idx_transactions_booking ON transactions(booking_id);
CREATE INDEX idx_transactions_provider ON transactions(provider_id);
-- Une mission ne peut être payée qu'une fois.
CREATE UNIQUE INDEX uq_transactions_one_live ON transactions(booking_id) WHERE status IN ('PENDING','CONFIRMED');

CREATE TABLE wallets (
    id             BIGSERIAL PRIMARY KEY,
    provider_id    BIGINT        NOT NULL UNIQUE REFERENCES users(id),
    balance        NUMERIC(12,0) NOT NULL DEFAULT 0 CHECK (balance >= 0),
    -- Commission des missions payées en espèces, retenue sur les prochains paiements mobile money.
    commission_due NUMERIC(12,0) NOT NULL DEFAULT 0 CHECK (commission_due >= 0),
    updated_at     TIMESTAMPTZ
);

CREATE TABLE withdrawals (
    id                 BIGSERIAL PRIMARY KEY,
    wallet_id          BIGINT        NOT NULL REFERENCES wallets(id),
    amount             NUMERIC(12,0) NOT NULL CHECK (amount > 0),
    mobile_money_phone VARCHAR(20)   NOT NULL,
    status             VARCHAR(20)   NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED','PROCESSED','REJECTED')),
    requested_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
    processed_at       TIMESTAMPTZ,
    processed_by       BIGINT        REFERENCES users(id)
);
CREATE INDEX idx_withdrawals_wallet ON withdrawals(wallet_id);

CREATE TABLE disputes (
    id          BIGSERIAL PRIMARY KEY,
    booking_id  BIGINT       NOT NULL REFERENCES bookings(id),
    opened_by   BIGINT       NOT NULL REFERENCES users(id),
    reason      VARCHAR(100) NOT NULL,
    description TEXT,
    status      VARCHAR(20)  NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','UNDER_REVIEW','RESOLVED','CLOSED')),
    resolution  TEXT,
    handled_by  BIGINT       REFERENCES users(id),
    opened_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    closed_at   TIMESTAMPTZ,
    CHECK (status NOT IN ('RESOLVED','CLOSED') OR resolution IS NOT NULL)
);
CREATE UNIQUE INDEX uq_disputes_one_open ON disputes(booking_id) WHERE status IN ('OPEN','UNDER_REVIEW');

CREATE TABLE subscriptions (
    id          BIGSERIAL PRIMARY KEY,
    provider_id BIGINT        NOT NULL REFERENCES users(id),
    plan        VARCHAR(50)   NOT NULL,
    amount      NUMERIC(12,0) NOT NULL CHECK (amount >= 0),
    starts_at   DATE          NOT NULL,
    ends_at     DATE,
    status      VARCHAR(20)   NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','EXPIRED','CANCELLED')),
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE boosts (
    id          BIGSERIAL PRIMARY KEY,
    provider_id BIGINT        NOT NULL REFERENCES users(id),
    starts_at   TIMESTAMPTZ   NOT NULL,
    ends_at     TIMESTAMPTZ   NOT NULL,
    amount      NUMERIC(12,0) NOT NULL CHECK (amount >= 0),
    status      VARCHAR(20)   NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','FINISHED','CANCELLED')),
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at)
);

CREATE TABLE platform_settings (
    id          BIGSERIAL PRIMARY KEY,
    setting_key VARCHAR(100) NOT NULL UNIQUE,
    value       TEXT         NOT NULL,
    description TEXT,
    updated_by  BIGINT       REFERENCES users(id),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT       REFERENCES users(id),
    action      VARCHAR(100) NOT NULL,
    entity_type VARCHAR(50),
    entity_id   BIGINT,
    old_values  JSONB,
    new_values  JSONB,
    ip_address  VARCHAR(45),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

-- Déclencheurs financiers (RG08, RG09, RG10, RG13) --------------------------

CREATE FUNCTION apply_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE due NUMERIC; kept NUMERIC;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.status = OLD.status THEN RETURN NEW; END IF;
        IF OLD.status <> 'PENDING' THEN
            RAISE EXCEPTION 'Transaction % déjà close (%)', OLD.id, OLD.status USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    IF NEW.status = 'CONFIRMED' THEN
        SELECT commission_due INTO STRICT due FROM wallets WHERE provider_id = NEW.provider_id FOR UPDATE;
        IF NEW.payment_method = 'CASH' THEN
            UPDATE wallets SET commission_due = commission_due + NEW.commission_amount, updated_at = now()
             WHERE provider_id = NEW.provider_id;
        ELSE
            kept := LEAST(due, NEW.provider_amount);
            UPDATE wallets SET balance = balance + NEW.provider_amount - kept,
                               commission_due = commission_due - kept, updated_at = now()
             WHERE provider_id = NEW.provider_id;
        END IF;
    END IF;
    INSERT INTO audit_logs(action, entity_type, entity_id, old_values, new_values)
    VALUES ('TRANSACTION_' || NEW.status, 'transactions', NEW.id,
            CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END, to_jsonb(NEW));
    RETURN NEW;
END $$;
CREATE TRIGGER trg_transactions AFTER INSERT OR UPDATE ON transactions
    FOR EACH ROW EXECUTE FUNCTION apply_transaction();

-- Le montant est débité dès la demande de retrait, et recrédité si elle est rejetée.
CREATE FUNCTION apply_withdrawal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE wallets SET balance = balance - NEW.amount, updated_at = now() WHERE id = NEW.wallet_id;
    ELSIF NEW.status = OLD.status THEN
        RETURN NEW;
    ELSIF OLD.status <> 'REQUESTED' THEN
        RAISE EXCEPTION 'Retrait % déjà traité', OLD.id USING ERRCODE = 'check_violation';
    ELSIF NEW.status = 'REJECTED' THEN
        UPDATE wallets SET balance = balance + OLD.amount, updated_at = now() WHERE id = NEW.wallet_id;
    END IF;
    INSERT INTO audit_logs(user_id, action, entity_type, entity_id, old_values, new_values)
    VALUES (NEW.processed_by, 'WITHDRAWAL_' || NEW.status, 'withdrawals', NEW.id,
            CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END, to_jsonb(NEW));
    RETURN NEW;
END $$;
CREATE TRIGGER trg_withdrawals AFTER INSERT OR UPDATE ON withdrawals
    FOR EACH ROW EXECUTE FUNCTION apply_withdrawal();
