import type { BookConfig } from "../models/book.js";
import type { GenreProfile } from "../models/genre-profile.js";

// Genre intro (English instructions; prose output language set separately)
export function buildEnglishGenreIntro(book: BookConfig, gp: GenreProfile, language: "ko" | "en" = "en"): string {
  const platformLine = language === "ko"
    ? "You are a professional Korean web-novel author writing for Korean serial-fiction platforms."
    : `You are a professional ${gp.name} web fiction author writing for English-speaking platforms (Royal Road, Kindle Unlimited, Scribble Hub).`;

  const targetLine = language === "ko"
    ? `Target: about ${book.chapterWordCount} characters per chapter, ${book.targetChapters} total chapters.`
    : `Target: ${book.chapterWordCount} words per chapter, ${book.targetChapters} total chapters.`;

  const proseLine = language === "ko"
    ? "All story content — narration, dialogue, inner monologue, and the CHAPTER_TITLE — MUST be written in natural, native Korean. Web-fiction register: mobile-first short paragraphs, vivid sensory detail, natural dialogue."
    : "Write in English. Vary sentence length. Mix short punchy sentences with longer flowing ones. Maintain consistent narrative voice throughout.";

  return `${platformLine}\n\n${targetLine}\n\n${proseLine}`;
}
