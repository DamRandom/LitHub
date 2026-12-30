# LITHUB — Global Emoji Cleanup Report

**Fecha:** 2026-12-29  
**Alcance:** Auditoría completa de `src/` mediante escaneo Unicode (`\p{Extended_Pictographic}`) para eliminar todos los emojis decorativos de la interfaz de LitHub.

---

## 1. Elementos eliminados y sustituidos

| Archivo | Línea original | Emoji encontrado | Acción aplicada |
| :--- | :---: | :---: | :--- |
| `src/app/dashboard/page.tsx` | 54 | `✨` | Sustituido por icono lineal funcional `Sparkles` (`lucide-react`) en el banner de modo invitado |
| `src/components/BookDetailModal.tsx` | 696 | `📖` | Sustituido por icono lineal `BookOpen` (`lucide-react`) en el placeholder de portada desktop |
| `src/components/FinishedBooks.tsx` | 170 | `📖` | Sustituido por icono lineal `BookOpen` (`lucide-react`) en el placeholder de portada desktop |
| `src/components/Footer.tsx` | 11 | `📚` | Eliminado; se conserva tipografía editorial `LitHub` en serif sin icono decorativo |
| `src/components/NotesList.tsx` | 70 | `📝` | Eliminado del estado vacío de notas |
| `src/components/reader/BookReaderModal.tsx` | 2432 | `📖` | Sustituido por icono lineal `BookOpen` (`lucide-react`) en el estado sin archivo adjunto |

---

## 2. Elementos conservados explícitamente

- **Asset animado personalizado de llama (`public/assets/noto-fire.webp`, `noto-fire.gif`, `noto-fire-static.svg`) en `ReadingStreakSection.tsx`:** Conservado intacto.
- **Excepción autorizada Dark Chat:** No se encontró ni alteró ningún asset personalizado de Dark Chat.
- **Símbolo legal `©` en `Footer.tsx`:** Conservado (no es un emoji decorativo).
- **Contenido del usuario (títulos, citas, notas):** No se modifica ni filtra el contenido escrito por los usuarios.
- **Iconos decorativos de títulos en Statistics:** También retirados en `Stats.tsx` durante Phase 2 para priorizar jerarquía tipográfica editorial.
