/**
 * Sayfaların ve veri dosyalarının andığı takım armalarını ve oyuncu
 * fotoğraflarını yerel statik dosyalara indirir. Sunucusuz işleve girmez.
 */
import fs from "node:fs";
import path from "node:path";
import https from "node:https";

const root = process.cwd();
const teamDir = path.join(root, "public/img/teams");
const playerDir = path.join(root, "public/img/players");
const skip = new Set(["node_modules", ".git", ".vercel", "work", "outputs", "public"]);

function walk(dir, acc, pred) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (entry.name.startsWith(".") || skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc, pred);
    else if (pred(entry.name)) acc.push(full);
  }
}

function collect(pattern, files) {
  const ids = new Set();
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(pattern)) ids.add(match[1]);
  }
  return ids;
}

const html = [];
const json = [];
walk(root, html, (name) => name.endsWith(".html"));
walk(path.join(root, "data"), json, (name) => name.endsWith(".json"));

const teamIds = collect(/football\/teams\/(\d+)\.png/g, html.concat(json));
const playerIds = collect(/football\/players\/(\d+)\.png/g, html.concat(json));

fs.mkdirSync(teamDir, { recursive: true });
fs.mkdirSync(playerDir, { recursive: true });

function download(url, dest) {
  return new Promise((resolve) => {
    const request = https.get(url, { timeout: 20000 }, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        resolve(false);
        return;
      }
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const body = Buffer.concat(chunks);
        if (body.length < 40) {
          resolve(false);
          return;
        }
        fs.writeFileSync(dest, body);
        resolve(true);
      });
    });
    request.on("error", () => resolve(false));
    request.on("timeout", () => {
      request.destroy();
      resolve(false);
    });
  });
}

async function pool(jobs, limit) {
  let index = 0;
  let ok = 0;
  let fail = 0;
  async function worker() {
    while (index < jobs.length) {
      const job = jobs[index];
      index += 1;
      const saved = await download(job.url, job.dest);
      if (saved) ok += 1;
      else fail += 1;
      if ((ok + fail) % 200 === 0) console.log(`logos: ${ok} saved, ${fail} missed, ${jobs.length - ok - fail} left`);
    }
  }
  await Promise.all(Array.from({ length: limit }, () => worker()));
  return { ok, fail };
}

const jobs = [];
for (const id of teamIds) {
  const dest = path.join(teamDir, `${id}.png`);
  if (!fs.existsSync(dest)) jobs.push({ url: `https://media.api-sports.io/football/teams/${id}.png`, dest });
}
for (const id of playerIds) {
  const dest = path.join(playerDir, `${id}.png`);
  if (!fs.existsSync(dest)) jobs.push({ url: `https://media.api-sports.io/football/players/${id}.png`, dest });
}

console.log(`logos: ${teamIds.size} teams, ${playerIds.size} players, ${jobs.length} to fetch`);
const result = await pool(jobs, 24);
console.log(`logos: saved ${result.ok}, missed ${result.fail}`);
