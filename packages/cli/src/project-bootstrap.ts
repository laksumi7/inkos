import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { GLOBAL_ENV_PATH } from "./utils.js";

export interface ProjectBootstrapOptions {
  readonly language?: "ko" | "en";
  readonly overwriteSupportFiles?: boolean;
}

async function hasGlobalConfig(): Promise<boolean> {
  // INKOS_GLOBAL_ENV_PATH override (tests isolate via this; prod uses ~/.inkos/.env)
  const globalEnvPath = process.env.INKOS_GLOBAL_ENV_PATH || GLOBAL_ENV_PATH;
  try {
    const content = await readFile(globalEnvPath, "utf-8");
    return content.includes("INKOS_LLM_API_KEY=") && !content.includes("your-api-key-here");
  } catch {
    return false;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function writeMaybe(path: string, content: string, overwrite: boolean): Promise<void> {
  if (!overwrite && await exists(path)) {
    return;
  }
  await writeFile(path, content, "utf-8");
}

const DEFAULT_GITIGNORE_ENTRIES = [".env", "node_modules/", ".DS_Store"] as const;

export async function ensureProjectGitignore(projectDir: string): Promise<void> {
  const path = join(projectDir, ".gitignore");
  let existing = "";
  if (await exists(path)) {
    existing = await readFile(path, "utf-8");
  }

  const existingEntries = new Set(
    existing
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#")),
  );
  const missing = DEFAULT_GITIGNORE_ENTRIES.filter((entry) => !existingEntries.has(entry));
  if (missing.length === 0) return;

  if (!existing) {
    await writeFile(path, `${missing.join("\n")}\n`, "utf-8");
    return;
  }

  const separator = existing.endsWith("\n") ? "" : "\n";
  await writeFile(path, `${existing}${separator}${missing.join("\n")}\n`, "utf-8");
}

function buildProjectConfig(projectDir: string, language: "ko" | "en", globalConfigured: boolean) {
  return {
    name: basename(projectDir),
    version: "0.1.0" as const,
    language,
    llm: {
      provider: "openai" as const,
      service: "custom",
      // Headless CLI projects (no ~/.inkos/.env) read INKOS_LLM_* from .env;
      // "studio" mode without any Studio service entry resolves an empty baseUrl
      // and fails API-key validation before per-agent modelOverrides are consulted.
      configSource: (globalConfigured ? "studio" : "env") as "studio" | "env",
      baseUrl: "",
      model: "",
      apiFormat: "chat" as const,
      stream: true,
    },
    notify: [],
    daemon: {
      schedule: {
        radarCron: "0 */6 * * *",
        writeCron: "*/15 * * * *",
      },
      maxConcurrentBooks: 3,
    },
  };
}

function buildProjectEnvTemplate(globalConfigured: boolean): string {
  if (globalConfigured) {
    return [
      "# Project-level LLM overrides (optional)",
      "# Global config at ~/.inkos/.env will be used by default.",
      "# Switch Studio to 'Use Studio config' (使用 Studio 配置) if you want per-project service settings.",
      "# Uncomment below to override for this project only:",
      "# INKOS_LLM_PROVIDER=openai",
      "# INKOS_LLM_BASE_URL=",
      "# INKOS_LLM_API_KEY=",
      "# INKOS_LLM_MODEL=",
      "",
      "# Web search (optional):",
      "# TAVILY_API_KEY=tvly-xxxxx",
      "",
    ].join("\n");
  }

  // No global config: this project runs headless. Write an ACTIVE local-LLM
  // scaffold so `inkos book create` works immediately (localhost endpoints are
  // API-key-optional). Adjust BASE_URL/MODEL to taste.
  return [
    "# Active LLM config for this project (headless mode — no global config found).",
    "# Defaults target a local llama.cpp server; edit BASE_URL/MODEL to change.",
    "INKOS_LLM_PROVIDER=custom",
    "INKOS_LLM_BASE_URL=http://127.0.0.1:18081/v1",
    "INKOS_LLM_MODEL=gemma4",
    "INKOS_LLM_API_KEY=not-needed",
    "",
    "# Per-agent model overrides read these from the environment, e.g.:",
    "# OPENROUTER_API_KEY=sk-or-...",
    "# GEMINI_API_KEY=...",
    "",
    "# Web search (optional):",
    "# TAVILY_API_KEY=tvly-xxxxx",
    "",
  ].join("\n");
}

export async function initializeProjectDirectory(
  projectDir: string,
  options: ProjectBootstrapOptions = {},
): Promise<{ globalConfigured: boolean }> {
  const language = options.language ?? "ko";
  const overwriteSupportFiles = options.overwriteSupportFiles ?? true;
  const configPath = join(projectDir, "inkos.json");

  if (await exists(configPath)) {
    throw new Error(`inkos.json already exists in ${projectDir}. Use a different directory or delete the existing project.`);
  }

  await mkdir(projectDir, { recursive: true });
  await mkdir(join(projectDir, "books"), { recursive: true });
  await mkdir(join(projectDir, "radar"), { recursive: true });

  const globalConfigured = await hasGlobalConfig();

  await writeFile(
    configPath,
    JSON.stringify(buildProjectConfig(projectDir, language, globalConfigured), null, 2),
    "utf-8",
  );

  await Promise.all([
    writeMaybe(join(projectDir, ".env"), buildProjectEnvTemplate(globalConfigured), overwriteSupportFiles),
    ensureProjectGitignore(projectDir),
    writeMaybe(join(projectDir, ".nvmrc"), "22\n", overwriteSupportFiles),
    writeMaybe(join(projectDir, ".node-version"), "22\n", overwriteSupportFiles),
  ]);

  return { globalConfigured };
}

export async function ensureProjectDirectoryInitialized(
  projectDir: string,
  options: Omit<ProjectBootstrapOptions, "overwriteSupportFiles"> = {},
): Promise<boolean> {
  const configPath = join(projectDir, "inkos.json");
  if (await exists(configPath)) {
    return false;
  }

  await initializeProjectDirectory(projectDir, {
    language: options.language,
    overwriteSupportFiles: false,
  });
  return true;
}
