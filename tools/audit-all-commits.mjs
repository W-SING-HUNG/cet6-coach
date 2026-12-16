#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const JSON_OUTPUT = process.argv.includes("--json");

function git(args, options = {}) {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  });
}

if (!existsSync(".git")) {
  console.error("not a git repository");
  process.exit(2);
}

// ── load the same rule set the working-tree gate uses ──
let rules;
try {
  rules = await import(pathToFileURL(join(process.cwd(), "tests", "support", "paper-fingerprints.ts")).href);
} catch (error) {
  console.error(`cannot load fingerprint rules: ${error.message}`);
  console.error("this audit is UNVERIFIED, which is a failure");
  process.exit(2);
}
const { REAL_PAPER_FINGERPRINTS, scanTextForFingerprints } = rules;

/**
 * Paths that must never have existed in any commit.
 *
 * Broader than the working-tree gate's list on purpose: a path that was once
 * committed and later removed is exactly the case a working-tree check misses.
 */
const FORBIDDEN_EVER = [
  [/(^|\/)\.(?!github\/)[\w-]+\//, "private project directory"],
  [/(^|\/)(?!README\.md$|SECURITY\.md$|CONTRIBUTING\.md$)[A-Z]{5,}\.md$/, "unpublished project document"],
  [/(^|\/)research-shots\//, "third-party screenshots without redistribution rights"],
  [/^private-content\//, "private study content"],
  [/^companion-content\//, "private study content"],
  [/^loopback-proof-content\//, "private study content"],
  [/^data\//, "local database directory"],
  [/^\.e2e\//, "E2E scratch data"],
  [/^\.next\//, "build output"],
  [/^node_modules\//, "installed dependencies"],
  [/^\.pnpm-store\//, "package-manager store"],
  [/(^|\/)public-export-manifest\.json$/, "export tooling output"],
  [/\.(db)(-wal|-shm)?$/, "database"],
  [/\.(log)$/i, "log file"],
  [/\.(pem|key|p12|pfx)$/i, "key material"],
  [/\.(mp3|wav|m4a)$/i, "audio asset"],
  [/\.(pdf|docx)$/i, "document asset"],
  [/\.tsbuildinfo$/, "generated build metadata"],
];

/** Commit-message patterns that must not appear. */
const FORBIDDEN_MESSAGE = [
  [/\b[A-Z][A-Za-z0-9._-]{2,23}\s+review\s+round\s+\d+/, "private reviewer attribution"],
  [/\breview(?:ed)?\s+by\s+(?:the\s+)?[A-Z][A-Za-z0-9._-]{2,23}\b/, "private reviewer attribution"],
  [/\b[A-Z][A-Z0-9]{2,15}\s+(?:FINAL\s+)?(?:PASS|APPROVED|SIGNED\s+OFF)\b/, "private sign-off"],
  [/\bfinal\s+pass\b/, "private sign-off"],
  [/\bD-\d{3}\b/, "internal decision-record identifier"],
  [/(?<![\w.])\.(?!git\b|env\b)[a-z]{3}\b/, "private directory reference"],
  [/\bOwner\b/, "private role label"],
];

/** Identity shapes that must not appear. */
const FORBIDDEN_IDENTITY = [
  [/@local$/i, "non-routable @local identity"],
  [/^(?:Implementation Agent|agent) </i, "generic agent identity"],
  [/^(?:cet6-prep|cet6)<</i, "project-name placeholder identity"],
];

/** Extensions read as text when scanning blob contents. */
const TEXT_EXTENSIONS = [
  ".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".md", ".css", ".html",
  ".yml", ".yaml", ".txt", ".svg", ".example", ".gitignore", ".gitattributes",
];

const commits = git(["rev-list", "--reverse", "HEAD"]).trim().split("\n").filter(Boolean);
const fingerprints = new Set(REAL_PAPER_FINGERPRINTS);

const results = [];

for (const [index, sha] of commits.entries()) {
  const violations = [];

  // ── metadata ──
  const meta = git(["show", "-s", "--format=%an <%ae>%n%cn <%ce>%n%aI%n%cI%n%B", sha]);
  const [author, committer, authorDate, committerDate, ...bodyParts] = meta.split("\n");
  const message = bodyParts.join("\n");

  for (const [pattern, category] of FORBIDDEN_IDENTITY) {
    if (pattern.test(author)) violations.push({ kind: "identity", detail: `author: ${category}` });
    if (pattern.test(committer)) violations.push({ kind: "identity", detail: `committer: ${category}` });
  }
  for (const [pattern, category] of FORBIDDEN_MESSAGE) {
    if (pattern.test(message)) violations.push({ kind: "message", detail: category });
  }

  // ── the full tree at this commit ──
  const tree = git(["ls-tree", "-r", "-z", "--full-tree", sha]);
  const entries = [];
  for (const record of tree.split("\0")) {
    if (record === "") continue;
    const tab = record.indexOf("\t");
    const metaParts = record.slice(0, tab).split(/\s+/);
    entries.push({ mode: metaParts[0], type: metaParts[1], blob: metaParts[2], path: record.slice(tab + 1) });
  }

  const pathCount = entries.length;

  for (const entry of entries) {
    for (const [pattern, category] of FORBIDDEN_EVER) {
      if (pattern.test(entry.path)) {
        violations.push({ kind: "path", detail: `${entry.path}: ${category}` });
        break;
      }
    }
    // Symlinks and submodules have no place in a source drop.
    if (entry.mode === "120000") violations.push({ kind: "object", detail: `${entry.path}: symlink object` });
    if (entry.mode === "160000") violations.push({ kind: "object", detail: `${entry.path}: submodule gitlink` });
  }

  // ── blob contents against the fingerprint rules ──
  let blobsScanned = 0;
  for (const entry of entries) {
    if (entry.type !== "blob") continue;
    if (!TEXT_EXTENSIONS.some((extension) => entry.path.endsWith(extension))) continue;
    let content;
    try {
      content = git(["cat-file", "blob", entry.blob]);
    } catch {
      continue;
    }
    blobsScanned += 1;
    const hits = scanTextForFingerprints(content, fingerprints);
    if (hits.length > 0) {
      violations.push({ kind: "content", detail: `${entry.path}: ${hits.length} exam-prose fingerprint hit(s)` });
    }
  }

  results.push({
    index: index + 1,
    sha,
    shortSha: sha.slice(0, 12),
    subject: message.split("\n")[0].trim(),
    author,
    committer,
    authorDate,
    committerDate,
    pathCount,
    blobsScanned,
    ok: violations.length === 0,
    violations,
  });
}

// ── output ──
const failed = results.filter((result) => !result.ok);

if (JSON_OUTPUT) {
  console.log(JSON.stringify({ commitCount: results.length, ok: failed.length === 0, results }, null, 2));
} else {
  console.log(`commits audited: ${results.length}\n`);
  for (const result of results) {
    // Dates that disagree between author and committer indicate a rewritten or
    // replayed commit — worth surfacing even when it is benign.
    const datesMatch = result.authorDate.slice(0, 10) === result.committerDate.slice(0, 10);
    console.log(
      `[${result.ok ? "PASS" : "FAIL"}] ${result.index}. ${result.shortSha}  ${result.subject}`,
    );
    console.log(`         author    : ${result.author}`);
    console.log(`         committer : ${result.committer}`);
    console.log(`         dates     : ${result.authorDate}${datesMatch ? "" : ` / ${result.committerDate} (differ)`}`);
    console.log(`         tree      : ${result.pathCount} path(s), ${result.blobsScanned} text blob(s) scanned`);
    for (const violation of result.violations) {
      console.log(`         ! ${violation.kind}: ${violation.detail}`);
    }
  }
  console.log("");
  console.log(
    failed.length === 0
      ? `all ${results.length} commit(s) clean`
      : `${failed.length} of ${results.length} commit(s) FAILED`,
  );
}

process.exit(failed.length === 0 ? 0 : 1);
