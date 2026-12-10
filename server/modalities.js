"use strict";
/* Definición central de las modalidades.
   - kinds: qué tipo de entradas del banco central (content_items, banco 'lexico') usa cada modalidad.
   - Solo se usan entradas con respaldo (verificado_documental o validado_hablante).
   - demoBank: contenido de demostración que se usa SOLO si el banco central no alcanza (p. ej., no hay audios autorizados). */
const MODALITIES = {
  vocabulario: { label: "Quiz de vocabulario", type: "choice", kinds: ["palabra"], demoBank: "vocabulario", length: 8, minLength: 4 },
  auditivo:    { label: "Duelo auditivo", type: "choice", kinds: ["palabra", "expresion"], requiresAudio: true, demoBank: "auditivo", length: 6, minLength: 4 },
  memorama:    { label: "Memorama", type: "memory", kinds: ["palabra"], demoBank: "vocabulario", pairs: 6, minPairs: 4, maxAttemptsFactor: 3 },
  expresiones: { label: "Reconocimiento de expresiones", type: "choice", kinds: ["expresion"], demoBank: "expresiones", length: 6, minLength: 4 },
  escritura:   { label: "Escritura", type: "writing", kinds: ["palabra"], demoBank: "vocabulario", length: 6, minLength: 4 }
};
const APPROVED = ["verificado_documental", "validado_hablante"];
const STATUSES = ["verificado_documental", "validado_hablante", "pendiente_hablante", "en_revision", "no_aprobado"];
module.exports = { MODALITIES, APPROVED, STATUSES };
