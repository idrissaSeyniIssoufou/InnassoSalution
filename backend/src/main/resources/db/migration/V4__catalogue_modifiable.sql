-- Une question retirée reste attachée aux anciennes demandes, mais n'est plus posée.
ALTER TABLE category_fields ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;
CREATE INDEX idx_users_created ON users(created_at);
CREATE INDEX idx_transactions_paid ON transactions(paid_at) WHERE status = 'CONFIRMED';
