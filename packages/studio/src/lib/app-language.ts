// 全局应用语言：非 React 模块（store slice、parts-builder、error-copy 等）无法用
// useI18n hook，从这里读取。App.tsx 在项目配置加载/切换语言时调用 setAppLanguage 同步。
export type AppLanguage = "ko" | "en";

let current: AppLanguage = "ko";

export function setAppLanguage(lang: AppLanguage): void {
  current = lang;
}

export function getAppLanguage(): AppLanguage {
  return current;
}

/**
 * Inline bilingual helper: tr(zh_string, en_string).
 * ko UI translation is pending — return English so the UI stays readable
 * instead of showing Chinese that the owner cannot parse.
 * TODO: replace zh values with Korean and switch on current language.
 */
export function tr(zh: string, en: string): string {
  return en;
}
