# Validación pendiente del contenido de Jiak Noki

Lista generada a partir de `server/content/lexico.json` y `server/content/curso.json`. Nada de esto se completó con contenido inventado.

## 1. Resumen

| Concepto | Cantidad |
|---|---|
| Entradas en el banco central | 83 |
| Con respaldo documental (se usan en juegos) | 79 |
| En revisión por discrepancias (no se evalúan) | 4 |
| Validadas por hablante | 0 |
| Con audio autorizado | 0 |
| Con ejemplo de uso validado | 0 |

## 2. Discrepancias que debe resolver un hablante o docente

| Palabra | Significado | Discrepancia |
|---|---|---|
| achai | padre, papá | DISCREPANCIA ENTRE FUENTES: el diccionario glosa «1. padre, papá 2. persona mayor o respetable, señor 3. dios»; la norma del INALI glosa «papá de hombre». Pendiente de revisión por hablante. |
| asoa | hijo o hija (de mujer) | DISCREPANCIA ENTRE FUENTES: el diccionario glosa «1. hijo o hija de mujer 2. dar a luz, parir»; la norma del INALI lo presenta como «hijo, padre». Pendiente de revisión. |
| muuni | frijol | DISCREPANCIA EN LA FUENTE: las entradas del diccionario escriben muuni (vocal larga), pero la sección de ortografía da el ejemplo muni «frijol». Pendiente de revisión. |
| tajkaim | tortilla | DISCREPANCIA EN LA FUENTE: las entradas del diccionario dan tajkaim, pero la sección de ortografía da el ejemplo taskari «tortilla». Pendiente de revisión. |

Además, el saltillo se imprime distinto en las fuentes: apóstrofo recto (') en la norma del INALI y tipográfico (’) en el diccionario. La app guarda la forma de la norma y acepta ambas al escribir, por ser el mismo signo. Conviene confirmarlo con un docente.

## 3. Entradas con formas múltiples (confirmar cuándo se usa cada una)

| Palabra | Formas registradas | Significado |
|---|---|---|
| ala | ala, jeewi, na'aka | sí |
| e'e | e'e, kaa | no |
| ae | ae, maala | madre, mamá |
| akoo | akoo, ako | hermana |
| kuchi'im | kuchi'im, jiwisiam, bwawiam | cuchillo |
| ji'osiam | ji'osiam, jiosiam, lipprom, liprom | libro |
| tosai | tosai, tosali | blanco |
| chukui | chukui, chukuli, chukuri | negro |
| sikii | sikii, sikili, sikiri | rojo |
| toloko | toloko, tewei | azul |
| siari | siari, siali | verde |
| yee | yee, wepul, we'epul, seenu, wepulai | uno |

Todas las formas se aceptan en Escritura porque están registradas en la fuente. Falta documentar si hay diferencias regionales o de uso.

## 4. Páginas por confirmar

Las páginas del diccionario se ubicaron por extracción automática del PDF y están marcadas «aprox., confirmar». Hay que cotejarlas con el libro y corregir el campo `ref` de cada fuente en `lexico.json` (o en la base de datos).

Estas entradas tienen una sola referencia y conviene confirmarlas primero:

¿Ketche allea? (¿Cómo estás?), asu (abuela (de mujer)), jaboi (abuelo (de hombre)), apa (abuelo (de mujer)), mo'obei (sombrero), tajo'ori (ropa), banko (silla), paaros (liebre), chikul (ratón), aakame (víbora de cascabel), jeeka (viento, aire), baa'am (agua), abai (elote), jo'ara (hogar, jacal), saila (hermano menor (de hombre)), waai (hermano o hermana menor), allea (feliz, contento), kutkosiali (verde obscuro), sialijewei (verde claro), saasikili (anaranjado)

## 5. Lecciones pendientes de contenido

| Unidad | Lección | Qué falta |
|---|---|---|
| Primer acercamiento | Reconocimiento de sonidos | Requiere grabaciones de hablantes competentes con autorización de uso. Aún no hay audios disponibles. |
| Construcción de expresiones | Expresiones sencillas | Las fuentes consultadas incluyen pocas expresiones completas. Se necesitan expresiones documentadas o validadas por hablantes. |
| Construcción de expresiones | Comprensión de frases | No hay frases de ejemplo validadas en las fuentes consultadas. No se inventarán. |
| Construcción de expresiones | Reconocimiento de estructuras | Requiere una explicación gramatical respaldada (por ejemplo, el programa de la SEP, que no se pudo consultar) y revisión de un docente o hablante. |
| Comprensión y escritura | Escuchar palabras | Requiere grabaciones auténticas y autorizadas. |
| Comprensión y escritura | Completar palabras | Ejercicio en desarrollo. |

## 6. Audios de pronunciación (ninguno disponible)

Se necesitan grabaciones de hablantes competentes, con autorización escrita de uso, para cada palabra o expresión. Prioridad sugerida: las 6 expresiones y palabras de la Unidad 2, después las Unidades 3 y 4.

Una posible fuente a evaluar es el conjunto de grabaciones de Mozilla Common Voice en yaqui; antes de usarlo hay que revisar su licencia, la competencia de quienes leen y la calidad. No se descargó ni se usó.

## 7. Ejemplos de uso

Ninguna entrada tiene un ejemplo validado: las fuentes consultadas no incluyen oraciones de ejemplo junto a estas palabras. La app muestra «Sin ejemplo validado todavía».

## 8. Fuentes

- **Buitimea Valenzuela, C., Estrada Fernández, Z., Grageda Bustamante, A. y Silva Encinas, M. C.; Bejípone Cruz, M. (autor de sección). Diccionario yaqui de bolsillo. Jiak noki-español / Español-Jiak noki. Hermosillo: Universidad de Sonora, 2016. ISBN 978-607-518-091-5.**
  - Derechos: D.R. © 2016 de los autores. Sin licencia abierta declarada: se usan entradas puntuales con cita, no el diccionario completo. Para un uso más amplio se requiere autorización de los titulares.
  - Notas: Escribe el saltillo con apóstrofo tipográfico (’). Las páginas registradas son aproximadas (ubicadas por extracción automática del PDF) y deben confirmarse contra el libro impreso.
- **Instituto Nacional de Lenguas Indígenas (INALI). Jiak noki ji'ojtei yoojio. Norma de escritura de la lengua Jiak noki (yaqui). México: INALI.**
  - Derechos: Documento público del INALI. No se localizó la declaración de derechos en la consulta; confirmar condiciones de reproducción.
  - Notas: Norma de referencia para la escritura. Escribe el saltillo con apóstrofo recto ('), llamado chu'aria. Año e ISBN no localizados en la consulta.
- **SEP, Dirección General de Educación Indígena, Intercultural y Bilingüe. Programa de estudio de Lengua Materna. Lengua Indígena: lengua yaqui (lmli_pe_00011).**
  - Derechos: Pendiente de revisar.
  - Notas: NO CONSULTADA: el servidor de la SEP respondió con error al intentar abrir el documento. Ninguna entrada se basa en esta fuente todavía.
