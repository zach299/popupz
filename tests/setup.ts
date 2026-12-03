process.env.DATABASE_URL ??= process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/signal_test";
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else process.env.DATABASE_URL = "postgres://postgres:postgres@localhost:5432/signal_test";
process.env.APP_ENCRYPTION_KEY ??= "test-encryption-key-0123456789-abcdefghijklmnop";
process.env.SESSION_SECRET ??= "test-session-secret-0123456789-abcdefghijklmnop";
process.env.APP_URL ??= "http://localhost:3000";
process.env.SIGNAL_MOCK_MODE = "true";
process.env.AI_PROVIDER = "mock";
