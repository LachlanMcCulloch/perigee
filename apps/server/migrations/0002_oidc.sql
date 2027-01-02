CREATE TABLE oidc_identities (issuer TEXT NOT NULL, subject TEXT NOT NULL, reader_id TEXT NOT NULL REFERENCES readers(id) ON DELETE CASCADE, PRIMARY KEY (issuer, subject));
