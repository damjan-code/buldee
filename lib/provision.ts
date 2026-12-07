// One-time setup: creates (or updates) the Buldee skills, environment and agents on
// Anthropic from the files in anthropic/, with the API key Vercel already holds.
// The same files `ant apply` reads, so the two routes stay in step.
import { readFile, readdir } from "node:fs/promises";
import { join, relative, resolve, basename } from "node:path";
import { toFile } from "@anthropic-ai/sdk";
import { parse as parseYaml } from "yaml";
import { client } from "./anthropic.js";

const ROOT = resolve(process.cwd(), "anthropic");
// "dailylog" is the Daily Log agent; the site also finds it by name (DAILYLOG_AGENT_NAME).
// "split" is the test-only take off that hands trade groups to parallel copies of itself.
// The site finds it by name (SPLIT_AGENT_NAME in lib/anthropic.ts), so it needs no Vercel variable.
const AGENT_FILES = { takeoff: "buldee-takeoff.md", estimate: "buldee-estimate.md", split: "buldee-takeoff-split.md", dailylog: "buldee-dailylog.md" } as const;

export type SetupResult = {
  takeoffAgentId: string;
  estimateAgentId: string;
  splitAgentId: string;
  dailylogAgentId: string;
  environmentId: string;
  log: string[];
};

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

function frontmatter(text: string): { meta: any; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error("agent file has no frontmatter");
  return { meta: parseYaml(m[1]), body: m[2].trim() };
}

async function skillFiles(dir: string) {
  const name = basename(dir);
  const paths = await walk(dir);
  if (!paths.some((p) => relative(dir, p) === "SKILL.md")) throw new Error(`${name} has no SKILL.md`);
  return Promise.all(
    paths.map(async (p) => toFile(await readFile(p), `${name}/${relative(dir, p).split("\\").join("/")}`)),
  );
}

async function listAll<T>(page: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of page) out.push(x);
  return out;
}

export async function provision(): Promise<SetupResult> {
  const log: string[] = [];

  // 1. Custom skills, by folder name. An existing skill gets a new version from the current files.
  const existingSkills = await listAll(client.skills.list({ source: "custom" }));
  const skillIds = new Map<string, string>();
  async function customSkill(dir: string): Promise<string> {
    const name = basename(dir);
    if (skillIds.has(name)) return skillIds.get(name)!;
    const files = await skillFiles(dir);
    const found = existingSkills.find((s) => s.display_name === name);
    let id: string;
    if (found) {
      await client.skills.versions.create(found.id, { files });
      id = found.id;
      log.push(`Skill ${name}: new version uploaded (${id})`);
    } else {
      id = (await client.skills.create({ files, display_name: name })).id;
      log.push(`Skill ${name}: created (${id})`);
    }
    skillIds.set(name, id);
    return id;
  }

  // 2. Environment, by name.
  const envDef = parseYaml(await readFile(join(ROOT, "environments", "buldee.yaml"), "utf8"));
  const envs = await listAll(client.beta.environments.list());
  const envFound = envs.find((e: any) => e.name === envDef.name && !e.archived_at);
  let environmentId: string;
  if (envFound) {
    await client.beta.environments.update(envFound.id, { config: envDef.config });
    environmentId = envFound.id;
    log.push(`Environment ${envDef.name}: updated (${environmentId})`);
  } else {
    environmentId = (await client.beta.environments.create({ name: envDef.name, config: envDef.config })).id;
    log.push(`Environment ${envDef.name}: created (${environmentId})`);
  }

  // 3. Agents, by name.
  const agents = await listAll(client.beta.agents.list());
  const ids: Record<string, string> = {};
  for (const [key, file] of Object.entries(AGENT_FILES)) {
    const { meta, body } = frontmatter(await readFile(join(ROOT, "agents", file), "utf8"));
    const skills: any[] = [];
    for (const s of meta.skills ?? []) {
      if (typeof s === "string") {
        skills.push({ type: "custom", skill_id: await customSkill(resolve(ROOT, "agents", s)), version: "latest" });
      } else {
        skills.push(s);
      }
    }
    const config: any = {
      name: meta.name,
      description: meta.description ?? null,
      model: meta.model,
      system: body,
      skills,
      tools: meta.tools ?? [],
      ...(meta.multiagent ? { multiagent: meta.multiagent } : {}),
    };
    const found = agents.find((a: any) => a.name === meta.name && !a.archived_at);
    if (found) {
      await client.beta.agents.update(found.id, { ...config, version: (found as any).version });
      ids[key] = found.id;
      log.push(`Agent ${meta.name}: updated (${found.id})`);
    } else {
      ids[key] = (await client.beta.agents.create(config)).id;
      log.push(`Agent ${meta.name}: created (${ids[key]})`);
    }
  }

  return { takeoffAgentId: ids.takeoff, estimateAgentId: ids.estimate, splitAgentId: ids.split, dailylogAgentId: ids.dailylog, environmentId, log };
}
