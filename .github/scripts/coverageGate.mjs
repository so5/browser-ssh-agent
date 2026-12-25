//fail if the coverage of a pull request is lower than that of its base. The tests of the base are not run again:
//the result of the base stored in Coveralls is used, or that of its newest ancestor which has one (a release commit has none)
//usage: node coverageGate.mjs <coverage-summary.json of the pull request>
//set ALLOW_DECREASE=true to report a decrease without failing
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const metrics = ["lines", "branches"];

export const compareCoverage = (base, head)=>{
  const rows = metrics.map((name)=>{
    const [before, after] = [base, head].map((summary)=>{
      const pct = summary.total?.[name]?.pct;
      if (typeof pct !== "number") {
        throw new TypeError(`no number for the coverage of ${name}: ${pct}`);
      }
      return pct;
    });
    return { name, before, after };
  });
  return { rows, decreased: rows.filter((e)=>{ return e.after < e.before; }).map((e)=>{ return e.name; }) };
};

//2 decimals which are not rounded up, as c8 does
const percent = (covered, total)=>{
  return Math.floor((10000 * covered) / total) / 100;
};

export const fromCoveralls = (build)=>{
  return {
    total: {
      lines: { pct: percent(build.covered_lines, build.relevant_lines) },
      branches: { pct: percent(build.covered_branches, build.relevant_branches) }
    }
  };
};

//null for 404, so that only a missing result is skipped
const getCoveralls = async (path, get)=>{
  const res = await get(`https://coveralls.io/${path}.json`);
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`Coveralls returned ${res.status} for ${path}`);
  }
  return res.json();
};

export const fetchCoveralls = async (sha, get = fetch)=>{
  const build = await getCoveralls(`builds/${sha}`, get);
  return build === null ? null : fromCoveralls(build);
};

export const hasCoveralls = async (repository, get = fetch)=>{
  return (await getCoveralls(`github/${repository}`, get)) !== null;
};

export const findBaseline = async (shas, read)=>{
  for (const sha of shas) {
    const summary = await read(sha);
    if (summary !== null) {
      return { sha, summary };
    }
  }
  return null;
};

const main = async (headFile)=>{
  //the parent of the merge commit of a pull request is its base
  const shas = execFileSync("git", ["log", "--first-parent", "--format=%H", "-n", "20", "HEAD^1"], { encoding: "utf8" }).split("\n").filter(Boolean);
  const found = await findBaseline(shas, fetchCoveralls);
  if (found === null) {
    if (!await hasCoveralls(process.env.GITHUB_REPOSITORY)) {
      console.log("::warning::nothing to compare with: nothing has been sent to Coveralls yet");
      return;
    }
    throw new Error(`no stored coverage for the ${shas.length} newest commits of the base`);
  }
  const { rows, decreased } = compareCoverage(found.summary, JSON.parse(fs.readFileSync(headFile, "utf8")));
  const report = [
    "### coverage",
    `| | ${found.sha.slice(0, 7)} | pull request |`,
    "|---|---|---|",
    ...rows.map((e)=>{ return `| ${e.name} | ${e.before}% | ${e.after}% |`; })
  ].join("\n");
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
  }
  if (decreased.length === 0) {
    return;
  }
  const message = `the coverage of ${decreased.join(" and ")} decreased`;
  if (process.env.ALLOW_DECREASE === "true") {
    console.log(`::warning::${message} (allowed by the label of the pull request)`);
    return;
  }
  console.log(`::error::${message}`);
  process.exitCode = 1;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv[2]);
}
