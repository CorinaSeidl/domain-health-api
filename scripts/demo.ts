import { createHash } from "node:crypto";
import { createHandler } from "../src/http/handler.js";
import { MemoryStore } from "../src/http/store/memory.js";
import { VERSION } from "../src/version.js";
import { fakeResolver } from "../test/harness/fake-dns.js";

const fixtureKey = "dh_" + "0".repeat(32);
const timestamp = Date.UTC(2026, 0, 1);
const resolver = fakeResolver({
  "example.com": {
    TXT: [["v=spf1 -all"]],
    MX: [{ priority: 10, exchange: "mx.example.com" }],
  },
  "_dmarc.example.com": { TXT: [["v=DMARC1; p=reject"]] },
  "mx.example.com": { A: ["192.0.2.10"] },
});

for (const scenario of ["healthy", "dmarc_timeout"]) {
  const handle = createHandler({
    resolver: {
      ...resolver,
      resolveTxt(name) {
        if (scenario === "dmarc_timeout" && name === "_dmarc.example.com") {
          return Promise.reject(
            Object.assign(new Error("Simulated DNS timeout"), {
              code: "ETIMEOUT",
            }),
          );
        }
        return resolver.resolveTxt(name);
      },
    },
    keyHashes: new Set([createHash("sha256").update(fixtureKey).digest("hex")]),
    limits: { perMinute: 10, perDay: 200 },
    store: new MemoryStore(() => timestamp),
    log: () => {},
    version: VERSION,
    now: () => new Date(timestamp),
  });

  const response = await handle(
    new Request("https://demo.invalid/v1/domain/check?domain=example.com", {
      headers: {
        authorization: `Bearer ${fixtureKey}`,
        "x-request-id": "1".repeat(32),
      },
    }),
  );
  if (!response.ok) {
    throw new Error(`${scenario}: unexpected HTTP status ${response.status}`);
  }
  console.log(
    JSON.stringify(
      { scenario, http_status: response.status, body: await response.json() },
      null,
      2,
    ),
  );
}
