import assert from "node:assert/strict";
import {
  assertSafeLocalTestDatabaseUrl,
  redactDatabaseUrl,
} from "../scripts/local-db-safety";

type TestFn = () => void | Promise<void>;
const tests: Array<{ name: string; fn: TestFn }> = [];

function test(name: string, fn: TestFn) {
  tests.push({ name, fn });
}

test("accepts valid 127.0.0.1 test database URL with sslmode=disable", () => {
  const target = assertSafeLocalTestDatabaseUrl(
    "postgresql://signalatlas_test:local_secret_123@127.0.0.1:55432/signalatlas_test?sslmode=disable"
  );
  assert.equal(target.host, "127.0.0.1");
  assert.equal(target.port, 55432);
  assert.equal(target.database, "signalatlas_test");
  assert.equal(target.sslmode, "disable");
  assert.equal(target.redactedUrl.includes("local_secret_123"), false);
});

test("accepts localhost and IPv6 loopback test URLs without sslmode", () => {
  const localhostTarget = assertSafeLocalTestDatabaseUrl(
    "postgres://signalatlas_test:local_secret_123@localhost:55432/signalatlas-test"
  );
  assert.equal(localhostTarget.host, "localhost");
  assert.equal(localhostTarget.database, "signalatlas-test");

  const ipv6Target = assertSafeLocalTestDatabaseUrl(
    "postgresql://signalatlas_test:local_secret_123@[::1]:55432/signalatlas_test"
  );
  assert.equal(ipv6Target.host, "[::1]");
});

test("rejects Neon and other remote hosts (fail-closed)", () => {
  assert.throws(
    () =>
      assertSafeLocalTestDatabaseUrl(
        "postgresql://user:secret@ep-quiet-hill-123456.us-east-2.aws.neon.tech:5432/neondb?sslmode=require"
      ),
    /not an allowed local loopback host/i
  );

  assert.throws(
    () =>
      assertSafeLocalTestDatabaseUrl(
        "postgresql://user:secret@db.example.com:55432/signalatlas_test?sslmode=disable"
      ),
    /not an allowed local loopback host/i
  );

  assert.throws(
    () =>
      assertSafeLocalTestDatabaseUrl(
        "postgresql://user:secret@0.0.0.0:55432/signalatlas_test?sslmode=disable"
      ),
    /not an allowed local loopback host/i
  );
});

test("rejects default port 5432 and missing ports", () => {
  assert.throws(
    () =>
      assertSafeLocalTestDatabaseUrl(
        "postgresql://signalatlas_test:local_secret_123@127.0.0.1:5432/signalatlas_test?sslmode=disable"
      ),
    /port 5432 is disallowed/i
  );

  assert.throws(
    () =>
      assertSafeLocalTestDatabaseUrl(
        "postgresql://signalatlas_test:local_secret_123@127.0.0.1/signalatlas_test?sslmode=disable"
      ),
    /explicit non-default port is required/i
  );
});

test("rejects non-test database names and unsafe sslmodes", () => {
  assert.throws(
    () =>
      assertSafeLocalTestDatabaseUrl(
        "postgresql://signalatlas_test:local_secret_123@127.0.0.1:55432/signalatlas?sslmode=disable"
      ),
    /must end with "_test" or "-test"/i
  );

  assert.throws(
    () =>
      assertSafeLocalTestDatabaseUrl(
        "postgresql://signalatlas_test:local_secret_123@127.0.0.1:55432/signalatlas_test?sslmode=require"
      ),
    /sslmode="require" is rejected/i
  );
});

test("rejects missing URL, non-postgres protocols, and placeholder passwords", () => {
  assert.throws(() => assertSafeLocalTestDatabaseUrl(""), /missing or empty/i);
  assert.throws(
    () =>
      assertSafeLocalTestDatabaseUrl(
        "mysql://user:local_secret_123@127.0.0.1:55432/signalatlas_test"
      ),
    /unsupported protocol/i
  );
  assert.throws(
    () =>
      assertSafeLocalTestDatabaseUrl(
        "postgresql://signalatlas_test:REPLACE_WITH_LOCAL_TEST_PASSWORD@127.0.0.1:55432/signalatlas_test?sslmode=disable"
      ),
    /non-placeholder local test password/i
  );
});

test("redactDatabaseUrl masks username and password", () => {
  const redacted = redactDatabaseUrl(
    "postgresql://admin_user:super_secret@127.0.0.1:55432/signalatlas_test?sslmode=disable"
  );
  assert.equal(redacted.includes("admin_user"), false);
  assert.equal(redacted.includes("super_secret"), false);
  assert.equal(redacted.includes("127.0.0.1:55432/signalatlas_test"), true);
});

async function run() {
  let failed = 0;
  for (const item of tests) {
    try {
      await item.fn();
      console.log(`PASS ${item.name}`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${item.name}`);
      console.error(error);
    }
  }
  console.log(`Completed ${tests.length - failed}/${tests.length} tests.`);
  if (failed > 0) {
    process.exit(1);
  }
}

void run();
