/** Any Postgres server where the tests may create and drop their own database. */
export const serverUrl = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:5432/postgres';
export const databaseName = 'payment_test';

const url = new URL(serverUrl);
url.pathname = `/${databaseName}`;
export const testDatabaseUrl = url.toString();
