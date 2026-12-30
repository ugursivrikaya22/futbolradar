import { execFileSync } from "node:child_process";
import {
  calendarMateriallyDifferent,
  dataMateriallyDifferent,
  isSyncDataPath
} from "./stableSyncCompare.mjs";

const RETIRED_PROJECTS = new Set([
  "prj_YsUzZ709WK4AuHOxTSNjyKIk37nR",
  "prj_gCBePx6FI4pstOGVedAfakovRQjN"
]);

// Only private operational files are ignored. Unknown paths, public content,
// SEO files, source code and configuration always require a build.
export function isOperationalOnly(file) {
  return /^(?:docs\/|outputs\/|editorial\/|\.github\/)/.test(file)
    || /^(?:README|AGENTS)\.md$/i.test(file);
}

export function buildDecision(env = process.env, cwd = process.cwd()) {
  if (RETIRED_PROJECTS.has(env.VERCEL_PROJECT_ID)) return { build: false, reason: "retired project" };
  const branch = env.VERCEL_GIT_COMMIT_REF || "";
  // Preview / feature / agent branches must not spend Build CPU Minutes.
  // Production remains enabled only for main. Docs-only skip still applies
  // after this gate, and only on main.
  if (env.VERCEL_ENV === "preview" || (branch && branch !== "main")) {
    return { build: false, reason: "only main builds; preview and non-production branches are skipped" };
  }
  const previous = env.VERCEL_GIT_PREVIOUS_SHA;
  const current = env.VERCEL_GIT_COMMIT_SHA;
  if (!/^[a-f0-9]{40}$/i.test(previous || "") || !/^[a-f0-9]{40}$/i.test(current || "")) {
    return { build: true, reason: "deployment comparison unavailable" };
  }
  // Aynı commit'in yeniden derlenmesi = Deploy Hook (Vercel Cron veri
  // tazelemesi, bkz. docs/vercel-cron.md). Fark boş olduğu için aşağıdaki
  // kural bunu atlardı; taze veri prebuild'de Supabase'ten okunur.
  if (previous.toLowerCase() === current.toLowerCase()) {
    return { build: true, reason: "same commit redeploy (deploy hook data refresh)" };
  }
  try {
    const files = execFileSync("git", ["diff", "--no-renames", "--name-only", "-z", previous, current, "--"], {
      cwd, encoding: "utf8", timeout: 15000, maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"]
    }).split("\0").filter(Boolean);
    if (files.every(isOperationalOnly)) {
      return { build: false, reason: "no public or runtime changes since previous deployment" };
    }
    if (files.every((file) => isOperationalOnly(file) || isTimestampOnlyDataFile(file, previous, current, cwd))) {
      return { build: false, reason: "only verification timestamps or derived sync metadata changed" };
    }
    return { build: true, reason: "public content, configuration or runtime changed" };
  } catch {
    return { build: true, reason: "comparison failed; preserve publication" };
  }
}

function readGitJson(cwd, sha, file) {
  try {
    const raw = execFileSync("git", ["show", `${sha}:${file}`], {
      cwd, encoding: "utf8", timeout: 15000, maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"]
    });
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isTimestampOnlyDataFile(file, previous, current, cwd) {
  if (!isSyncDataPath(file)) return false;
  const before = readGitJson(cwd, previous, file);
  const after = readGitJson(cwd, current, file);
  if (!before || !after) return false;
  return file.endsWith("fixture-calendar.json")
    ? !calendarMateriallyDifferent(before, after)
    : !dataMateriallyDifferent(before, after);
}
