"use strict";
// Ejecuta todas las suites (excepto E2E, que requiere navegador: npm run test:e2e).
process.removeAllListeners("warning"); process.on("warning", (w) => { if (w.name !== "ExperimentalWarning") console.warn(w); });
const suites = ["./engine.test.js", "./backend.test.js", "./netcheck.test.js", "./intel.test.js"].filter((f) => { try { require.resolve(f); return true; } catch (_) { return false; } });
(async () => {
  let ok = 0, fail = 0;
  for (const f of suites) { const r = await require(f).run(); ok += r.ok; fail += r.fail; }
  console.log("\n══ TOTAL: " + ok + " correctas, " + fail + " fallidas ══");
  process.exit(fail ? 1 : 0);
})();
