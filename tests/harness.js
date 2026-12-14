"use strict";
// Mini ejecutor de pruebas (sin dependencias). Uso: const t = require("./harness")("nombre"); t.test("…", fn); t.run();
module.exports = function suite(name) {
  const tests = [];
  return {
    test: (title, fn) => tests.push({ title, fn }),
    async run() {
      let ok = 0, fail = 0;
      console.log("\n▶ " + name);
      for (const t of tests) {
        try { await t.fn(); ok++; console.log("  ✓ " + t.title); }
        catch (e) { fail++; console.log("  ✗ " + t.title + "\n      " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n      ") : e)); }
      }
      console.log("  " + ok + "/" + tests.length + " correctas" + (fail ? ", " + fail + " FALLIDAS" : ""));
      if (fail) process.exitCode = 1;
      return { ok, fail };
    }
  };
};
