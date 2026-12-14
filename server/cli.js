"use strict";
/* Consola de administración local (se ejecuta en el servidor, no por la web).
   Uso:
     LG_ADMIN_PASSWORD='…' node server/cli.js create-admin correo@ejemplo.com "Nombre"
     node server/cli.js set-role correo@ejemplo.com admin|user
     node server/cli.js purge
     node server/cli.js backup [carpeta] [cuántos conservar]
   La contraseña se lee de la variable LG_ADMIN_PASSWORD o de la entrada estándar (no queda en el historial del shell). */
const { openDb } = require("./db.js");
const { createServices } = require("./services.js");
const S = require("./security.js");
const db = openDb(process.env.LG_DB || "./data/linkguard.db");
const svc = createServices(db);
const [cmd, a1, a2] = process.argv.slice(2);
const readStdin = () => new Promise((res) => { let d = ""; process.stdin.on("data", (c) => (d += c)); process.stdin.on("end", () => res(d.trim())); });
(async () => {
  try {
    if (cmd === "create-admin") {
      const pw = process.env.LG_ADMIN_PASSWORD || (process.stdin.isTTY ? "" : await readStdin());
      if (!a1 || !pw) throw new Error("Uso: LG_ADMIN_PASSWORD=… node server/cli.js create-admin correo [nombre]  (o envía la contraseña por stdin)");
      const r = await svc.cliCreateAdmin(a1, pw, a2);
      console.log(r.created ? "Administrador creado (id " + r.userId + ")." : "La cuenta ya existía: ahora es administradora (id " + r.userId + ").");
    } else if (cmd === "set-role") {
      const email = S.V.email(a1 || ""); if (!["user", "admin"].includes(a2)) throw new Error("Rol: user o admin");
      const u = db.prepare("SELECT id, role FROM users WHERE email=?").get(email); if (!u) throw new Error("No existe esa cuenta");
      if (u.role === "admin" && a2 !== "admin" && db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND status='active'").get().n <= 1) throw new Error("Debe quedar al menos un administrador activo");
      db.prepare("UPDATE users SET role=? WHERE id=?").run(a2, u.id);
      db.prepare("INSERT INTO audit_log(actor_id,action,target_user_id,detail,created_at) VALUES(NULL,'cli_rol',?,?,?)").run(u.id, u.role + " → " + a2, new Date().toISOString());
      console.log("Rol actualizado.");
    } else if (cmd === "purge") { svc.purgeAll(); console.log("Purga de retención aplicada."); }
    else if (cmd === "backup") {
      // Copia consistente de la base (VACUUM INTO) y rotación: conserva las últimas N (por defecto 7).
      const fs = require("fs"), path = require("path");
      const dir = a1 || path.join(path.dirname(path.resolve(process.env.LG_DB || "./data/linkguard.db")), "backups");
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const file = path.join(dir, "linkguard-" + new Date().toISOString().replace(/[:.]/g, "-") + ".db");
      db.exec("VACUUM INTO '" + file.replace(/'/g, "''") + "'"); fs.chmodSync(file, 0o600);
      const keep = Number(a2 || 7), all = fs.readdirSync(dir).filter((f) => /^linkguard-.*\.db$/.test(f)).sort();
      for (const f of all.slice(0, Math.max(0, all.length - keep))) fs.unlinkSync(path.join(dir, f));
      console.log("Respaldo creado: " + file);
    }
    else { console.log("Comandos: create-admin, set-role, purge, backup [carpeta] [conservar]"); process.exitCode = 2; }
  } catch (e) { console.error("Error:", e.message); process.exitCode = 1; }
  finally { db.close(); }
})();
