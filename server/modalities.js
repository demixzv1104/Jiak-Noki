"use strict";
/* Definición central de las modalidades. 'bank' indica de qué banco de contenido toma los retos. */
const MODALITIES = {
  vocabulario: { label: "Quiz de vocabulario", type: "choice", bank: "vocabulario", length: 8 },
  auditivo:    { label: "Duelo auditivo", type: "choice", bank: "auditivo", length: 6 },
  memorama:    { label: "Memorama", type: "memory", bank: "vocabulario", pairs: 6, maxAttemptsFactor: 3 },
  expresiones: { label: "Reconocimiento de expresiones", type: "choice", bank: "expresiones", length: 6 },
  escritura:   { label: "Escritura", type: "writing", bank: "vocabulario", length: 6 }
};
module.exports = { MODALITIES };
