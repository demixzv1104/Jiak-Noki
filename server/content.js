"use strict";
/* =====================================================================================
   CONTENIDO DE DEMOSTRACIÓN — NO ES LENGUA YAQUI.
   Las etiquetas «Palabra demo», «Clip demo» y «Expresión demo» son marcadores. Los significados
   en español están emparejados de forma arbitraria. Los «clips» son tonos sintéticos de prueba,
   NO grabaciones ni pronunciaciones. Todo debe sustituirse por contenido aportado o validado por
   hablantes antes de usarse con fines educativos reales (ver docs/CONTENIDO.md).
   ===================================================================================== */
const VOCAB = [["agua",800],["sol",800],["casa",800],["luna",800],["venado",900],["cerro",900],["camino",900],["fuego",900],
  ["maíz",1000],["río",1000],["viento",1000],["nube",1000],["familia",1100],["trabajo",1100],["amigo",1100],["noche",1100],
  ["aprender",1250],["caminar",1250],["escuchar",1250],["recordar",1250],["comunidad",1400],["tradición",1400],["territorio",1400],["memoria",1400]];
const EXPR = [["Saludo al llegar",800],["Despedida",800],["Agradecimiento",800],["Pedir permiso",900],["Preguntar cómo está alguien",900],
  ["Responder que se está bien",900],["Disculparse",1000],["Invitar a pasar",1000],["Desear buen viaje",1100],["Felicitar a alguien",1100],
  ["Pedir que repitan",1200],["Decir que no se entiende",1200],["Presentarse",1250],["Preguntar el nombre",1250],["Ofrecer ayuda",1400],["Aceptar una invitación",1400]];
const AUDIO = [["agua",800],["sol",800],["casa",850],["luna",850],["venado",900],["cerro",950],["fuego",1000],["río",1000],
  ["viento",1100],["nube",1100],["familia",1200],["amigo",1200],["noche",1300],["camino",1300],["memoria",1400],["comunidad",1400]];
const NOTES = [262, 294, 330, 349, 392, 440, 494, 523, 587, 659];
// Patrón de tonos determinista por posición: solo distingue clips entre sí.
const tonePattern = (i) => [NOTES[i % 10], NOTES[(i * 3 + 2) % 10], NOTES[(i * 7 + 5) % 10]].join(",");

const pad = (i) => String(i + 1).padStart(2, "0");
const BANKS = {
  vocabulario: VOCAB.map(([meaning, d], i) => ({ label: "Palabra demo " + pad(i), meaning, difficulty: d, media: null })),
  expresiones: EXPR.map(([meaning, d], i) => ({ label: "Expresión demo " + pad(i), meaning, difficulty: d, media: null })),
  auditivo: AUDIO.map(([meaning, d], i) => ({ label: "Clip demo " + pad(i), meaning, difficulty: d, media: "tones:" + tonePattern(i) }))
};
module.exports = { BANKS };
