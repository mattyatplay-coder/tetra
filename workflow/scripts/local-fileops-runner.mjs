#!/usr/bin/env node

import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
const MAX_FILE_CHARS = 40_000;
const MAX_TOTAL_FILE_CHARS = 120_000;
const MAX_RESPONSE_CHARS = 200_000;
const MAX_OPERATIONS = 12;
const RAW_RESPONSE_FILE = "local-runner-raw-response.txt";

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      i += 1;
      opts[arg.slice(2)] = argv[i] || "";
    }
  }
  return opts;
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function normalizeRepoPath(filePath) {
  return String(filePath || "").replace(/\\/g, "/").replace(/^\.\//, "");
}

function safeResolveUnder(root, repoRelativePath) {
  const normalized = normalizeRepoPath(repoRelativePath);
  if (!normalized || path.isAbsolute(normalized) || normalized.includes("\0")) {
    throw new Error(`invalid repo-relative path: ${repoRelativePath}`);
  }
  const resolved = path.resolve(root, normalized);
  const relative = path.relative(root, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`path escapes target repo: ${repoRelativePath}`);
  }
  return { normalized, resolved };
}

function looksLikeGlob(value) {
  return /[*?{}]/.test(value);
}

function getJson(url) {
  return new Promise((resolve) => {
    const request = http.get(url, { timeout: 2500 }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        try {
          resolve({
            ok: response.statusCode >= 200 && response.statusCode < 300,
            statusCode: response.statusCode,
            json: JSON.parse(body || "{}"),
          });
        } catch (error) {
          resolve({
            ok: false,
            statusCode: response.statusCode,
            error: error.message,
          });
        }
      });
    });
    request.on("timeout", () => {
      request.destroy(new Error("request timed out"));
    });
    request.on("error", (error) => {
      resolve({
        ok: false,
        statusCode: null,
        error: error.message,
      });
    });
  });
}

function postJson(url, payload, timeoutMs = 120_000) {
  return new Promise((resolve) => {
    const parsed = new URL(url);
    const body = JSON.stringify(payload);
    const request = http.request({
      hostname: parsed.hostname,
      port: parsed.port,
      path: `${parsed.pathname}${parsed.search}`,
      method: "POST",
      timeout: timeoutMs,
      headers: {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
      },
    }, (response) => {
      let responseBody = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        responseBody += chunk;
        if (responseBody.length > MAX_RESPONSE_CHARS) {
          request.destroy(new Error("response exceeded maximum size"));
        }
      });
      response.on("end", () => {
        try {
          resolve({
            ok: response.statusCode >= 200 && response.statusCode < 300,
            statusCode: response.statusCode,
            json: JSON.parse(responseBody || "{}"),
            body: responseBody,
          });
        } catch (error) {
          resolve({
            ok: false,
            statusCode: response.statusCode,
            error: error.message,
            body: responseBody,
          });
        }
      });
    });
    request.on("timeout", () => {
      request.destroy(new Error("request timed out"));
    });
    request.on("error", (error) => {
      resolve({
        ok: false,
        statusCode: null,
        error: error.message,
      });
    });
    request.write(body);
    request.end();
  });
}

function readPacket(packetPath) {
  if (!packetPath || !fs.existsSync(packetPath)) {
    throw new Error(`task packet not found: ${packetPath || "<missing>"}`);
  }
  return JSON.parse(fs.readFileSync(packetPath, "utf8"));
}

function resolvePacketPathValue(value, { targetRepo, evidenceDir }) {
  return String(value || "")
    .replaceAll("<TARGET_REPO>", targetRepo)
    .replaceAll("${TARGET_REPO}", targetRepo)
    .replaceAll("<EVIDENCE_DIR>", evidenceDir)
    .replaceAll("${EVIDENCE_DIR}", evidenceDir);
}

function loadAllowedFiles({ packet, targetRepo }) {
  const allowed = new Map();
  let totalChars = 0;
  for (const [index, entry] of (packet.allowed_files || []).entries()) {
    if (!entry?.path || !entry?.state) {
      throw new Error(`allowed_files[${index}] must include path and state`);
    }
    if (looksLikeGlob(entry.path)) {
      throw new Error(`allowed_files[${index}] must be exact, not a glob: ${entry.path}`);
    }
    const { normalized, resolved } = safeResolveUnder(targetRepo, entry.path);
    if (allowed.has(normalized)) {
      throw new Error(`duplicate allowed file: ${normalized}`);
    }
    const exists = fs.existsSync(resolved);
    const stat = exists ? fs.statSync(resolved) : null;
    if (exists && !stat.isFile()) {
      throw new Error(`allowed path is not a file: ${normalized}`);
    }
    if (entry.state === "existing" && !exists) {
      throw new Error(`allowed existing file is missing: ${normalized}`);
    }
    if (entry.state === "new" && exists) {
      throw new Error(`allowed new file already exists: ${normalized}`);
    }
    const parent = path.dirname(resolved);
    if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) {
      throw new Error(`allowed file parent directory is missing: ${normalized}`);
    }
    const content = exists ? fs.readFileSync(resolved, "utf8") : "";
    if (content.length > MAX_FILE_CHARS) {
      throw new Error(`allowed file exceeds ${MAX_FILE_CHARS} chars: ${normalized}`);
    }
    totalChars += content.length;
    if (totalChars > MAX_TOTAL_FILE_CHARS) {
      throw new Error(`allowed file context exceeds ${MAX_TOTAL_FILE_CHARS} chars`);
    }
    allowed.set(normalized, {
      path: normalized,
      absolute_path: resolved,
      state: entry.state,
      reason: entry.reason || "",
      exists,
      content,
    });
  }
  if (allowed.size === 0) {
    throw new Error("task packet has no allowed files");
  }
  return allowed;
}

function validateForbiddenFiles({ packet, targetRepo, allowed }) {
  const forbidden = [];
  for (const [index, item] of (packet.forbidden_files || []).entries()) {
    if (!item || typeof item !== "string") {
      throw new Error(`forbidden_files[${index}] must be a string`);
    }
    if (looksLikeGlob(item)) {
      throw new Error(`forbidden_files[${index}] must not be a glob: ${item}`);
    }
    const normalized = normalizeRepoPath(item);
    forbidden.push(normalized);
    if (allowed.has(normalized)) {
      throw new Error(`file is both allowed and forbidden: ${normalized}`);
    }
    if (!path.isAbsolute(normalized) && normalized.includes("..")) {
      safeResolveUnder(targetRepo, normalized);
    }
  }
  if (!forbidden.length) {
    throw new Error("task packet must include forbidden_files");
  }
  return forbidden;
}

function buildPrompt({ packet, allowed, forbidden }) {
  const fileBlocks = [...allowed.values()].map((file) => ({
    path: file.path,
    state: file.state,
    reason: file.reason,
    exists: file.exists,
    content: file.content,
  }));

  return [
    "You are an FF5 bounded local file-ops executor.",
    "Return only valid JSON. Do not use markdown. Do not explain outside JSON.",
    "You may only propose operations for paths listed in allowed_files.",
    "Never invent paths. Never touch forbidden_files. Never write evidence artifacts.",
    "If the task cannot be completed with the provided file contents, return status BLOCKED.",
    "Use replace_exact for existing files. Use write_file only for allowed new files that do not already exist.",
    "The harness will run validation commands after you exit; do not include commands to run.",
    "",
    "Required response schema:",
    JSON.stringify({
      status: "PROPOSE_CHANGES",
      reason: "short reason",
      operations: [
        {
          op: "replace_exact",
          path: "repo-relative allowed path",
          old: "exact old text",
          new: "replacement text",
        },
        {
          op: "write_file",
          path: "repo-relative allowed new-file path",
          content: "complete new file content",
        },
      ],
    }, null, 2),
    "",
    "Alternative blocked response schema:",
    JSON.stringify({
      status: "BLOCKED",
      reason: "specific blocker",
      operations: [],
    }, null, 2),
    "",
    "Task packet:",
    JSON.stringify({
      lane_id: packet.lane_id,
      task: packet.task,
      preconditions: packet.preconditions || [],
      discovery_evidence: packet.discovery_evidence || [],
      success_criteria: packet.success_criteria || [],
      non_goals: packet.task?.non_goals || [],
      allowed_files: fileBlocks,
      forbidden_files: forbidden,
    }, null, 2),
  ].join("\n");
}

function buildRepairPrompt({ rawText, parseError, originalPrompt }) {
  return [
    "You returned invalid JSON to the FF5 bounded local file-ops executor.",
    "Repair the response into valid JSON only. Do not add markdown. Do not explain outside JSON.",
    "Preserve the intended file operation only if it fits one of the schemas below.",
    "Use the original task context below to copy exact old text from allowed_files.",
    "Never invent placeholder class names, shortened code, or approximate old text.",
    "If the intended operation is unclear, return BLOCKED.",
    "",
    "Allowed response schema:",
    JSON.stringify({
      status: "PROPOSE_CHANGES",
      reason: "short reason",
      operations: [
        {
          op: "replace_exact",
          path: "repo-relative allowed path",
          old: "exact old text",
          new: "replacement text",
        },
      ],
    }, null, 2),
    "",
    "Blocked response schema:",
    JSON.stringify({
      status: "BLOCKED",
      reason: "specific blocker",
      operations: [],
    }, null, 2),
    "",
    `Parse error: ${parseError.message}`,
    "",
    "Invalid response to repair:",
    rawText,
    "",
    "Original task context:",
    originalPrompt,
  ].join("\n");
}

function parseModelProposal(rawText) {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("model returned empty response");
  }
  try {
    return JSON.parse(rawText);
  } catch (directError) {
    const start = rawText.indexOf("{");
    const end = rawText.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error(`model response was not JSON: ${directError.message}`);
    }
    try {
      return JSON.parse(rawText.slice(start, end + 1));
    } catch (extractedError) {
      throw new Error(`model response was not valid JSON: ${extractedError.message}`);
    }
  }
}

function writeModelResponseArtifacts({ evidenceDir, modelResponse, proposal = null, parseError = null, repairLoops = 0 }) {
  fs.writeFileSync(path.join(evidenceDir, RAW_RESPONSE_FILE), modelResponse.raw || "");
  writeJson(path.join(evidenceDir, "local-runner-response.json"), {
    schema_version: "1.0.0",
    mocked: modelResponse.mocked,
    mock_env: modelResponse.mock_env || null,
    raw_response_path: path.join(evidenceDir, RAW_RESPONSE_FILE),
    raw: modelResponse.raw,
    parse_status: parseError ? "FAIL" : "PASS",
    parse_error: parseError ? parseError.message : null,
    parsed: proposal,
    usage: modelResponse.usage,
    duration_ms: modelResponse.duration_ms,
    ollama_done: modelResponse.ollama_done ?? null,
    done_reason: modelResponse.done_reason ?? null,
    repair_loops: repairLoops,
  });
}

async function parseModelProposalWithRepair({ modelResponse, ollamaModel, prompt, evidenceDir }) {
  try {
    const proposal = parseModelProposal(modelResponse.raw);
    writeModelResponseArtifacts({ evidenceDir, modelResponse, proposal });
    return {
      proposal,
      response: modelResponse,
      repair_loops: 0,
      parse_repair: null,
    };
  } catch (parseError) {
    writeModelResponseArtifacts({ evidenceDir, modelResponse, parseError });
    const repairPrompt = buildRepairPrompt({ rawText: modelResponse.raw || "", parseError, originalPrompt: prompt });
    let repairResponse;
    try {
      repairResponse = await callModel({
        ollamaModel,
        prompt: repairPrompt,
        mockEnvName: "FF5_LOCAL_FILEOPS_REPAIR_MOCK_RESPONSE",
      });
      fs.writeFileSync(path.join(evidenceDir, "local-runner-repair-raw-response.txt"), repairResponse.raw || "");
      const repairedProposal = parseModelProposal(repairResponse.raw);
      writeJson(path.join(evidenceDir, "local-runner-repair-response.json"), {
        schema_version: "1.0.0",
        mocked: repairResponse.mocked,
        mock_env: repairResponse.mock_env || null,
        raw_response_path: path.join(evidenceDir, "local-runner-repair-raw-response.txt"),
        raw: repairResponse.raw,
        parse_status: "PASS",
        parsed: repairedProposal,
        usage: repairResponse.usage,
        duration_ms: repairResponse.duration_ms,
        ollama_done: repairResponse.ollama_done ?? null,
        done_reason: repairResponse.done_reason ?? null,
        original_parse_error: parseError.message,
      });
      return {
        proposal: repairedProposal,
        response: repairResponse,
        repair_loops: 1,
        parse_repair: {
          status: "PASS",
          original_parse_error: parseError.message,
        },
      };
    } catch (repairError) {
      if (repairResponse) {
        writeJson(path.join(evidenceDir, "local-runner-repair-response.json"), {
          schema_version: "1.0.0",
          mocked: repairResponse.mocked,
          mock_env: repairResponse.mock_env || null,
          raw_response_path: path.join(evidenceDir, "local-runner-repair-raw-response.txt"),
          raw: repairResponse.raw,
          parse_status: "FAIL",
          parse_error: repairError.message,
          usage: repairResponse.usage,
          duration_ms: repairResponse.duration_ms,
          ollama_done: repairResponse.ollama_done ?? null,
          done_reason: repairResponse.done_reason ?? null,
          original_parse_error: parseError.message,
        });
      }
      throw new Error(`model response JSON parse failed and one repair loop failed: ${parseError.message}; repair_error=${repairError.message}`);
    }
  }
}

function validateAndApplyOperations({ proposal, allowed, evidenceDir }) {
  if (!proposal || typeof proposal !== "object") {
    throw new Error("proposal must be an object");
  }
  if (proposal.status === "BLOCKED") {
    return {
      status: "BLOCKED",
      reason: proposal.reason || "model reported blocked",
      operations: [],
      applied: [],
    };
  }
  if (proposal.status !== "PROPOSE_CHANGES") {
    throw new Error(`unsupported proposal status: ${proposal.status || "<missing>"}`);
  }
  if (!Array.isArray(proposal.operations) || proposal.operations.length === 0) {
    throw new Error("proposal must include at least one operation");
  }
  if (proposal.operations.length > MAX_OPERATIONS) {
    throw new Error(`proposal exceeds ${MAX_OPERATIONS} operations`);
  }

  const nextContents = new Map([...allowed.values()].map((file) => [file.path, file.content]));
  const applied = [];

  for (const [index, operation] of proposal.operations.entries()) {
    if (!operation || typeof operation !== "object") {
      throw new Error(`operations[${index}] must be an object`);
    }
    const op = operation.op;
    const operationPath = normalizeRepoPath(operation.path);
    const file = allowed.get(operationPath);
    if (!file) {
      throw new Error(`operation path is not allowed: ${operation.path || "<missing>"}`);
    }
    if (op === "replace_exact") {
      if (!file.exists) {
        throw new Error(`replace_exact requires existing file: ${operationPath}`);
      }
      if (typeof operation.old !== "string" || !operation.old.length) {
        throw new Error(`replace_exact requires non-empty old text: ${operationPath}`);
      }
      if (typeof operation.new !== "string") {
        throw new Error(`replace_exact requires new text: ${operationPath}`);
      }
      if (operation.old === operation.new) {
        throw new Error(`replace_exact is a no-op: ${operationPath}`);
      }
      const current = nextContents.get(operationPath);
      const matches = countOccurrences(current, operation.old);
      if (matches !== 1) {
        throw new Error(`replace_exact requires exactly one match in ${operationPath}; found ${matches}`);
      }
      nextContents.set(operationPath, current.replace(operation.old, operation.new));
      applied.push({
        op,
        path: operationPath,
        old_chars: operation.old.length,
        new_chars: operation.new.length,
      });
    } else if (op === "write_file") {
      if (file.exists || file.state === "existing") {
        throw new Error(`write_file only allowed for absent new/optional files: ${operationPath}`);
      }
      const content = typeof operation.content === "string"
        ? operation.content
        : typeof operation.new === "string"
          ? operation.new
          : null;
      if (typeof content !== "string" || !content.length) {
        throw new Error(`write_file requires non-empty content: ${operationPath}`);
      }
      nextContents.set(operationPath, content);
      applied.push({
        op,
        path: operationPath,
        chars: content.length,
        ...(operation.content === undefined && typeof operation.new === "string"
          ? { normalized_from: "new" }
          : {}),
      });
    } else {
      throw new Error(`unsupported operation: ${op || "<missing>"}`);
    }
  }

  writeJson(path.join(evidenceDir, "local-fileops-dry-run.json"), {
    schema_version: "1.0.0",
    status: "PASS",
    operations: applied,
  });

  for (const [repoPath, content] of nextContents.entries()) {
    const file = allowed.get(repoPath);
    if (content !== file.content) {
      fs.writeFileSync(file.absolute_path, content);
    }
  }

  return {
    status: "PASS",
    reason: proposal.reason || "operations applied",
    operations: applied,
    applied,
  };
}

function countOccurrences(haystack, needle) {
  let count = 0;
  let index = 0;
  while (needle && index !== -1) {
    index = haystack.indexOf(needle, index);
    if (index !== -1) {
      count += 1;
      index += needle.length;
    }
  }
  return count;
}

async function callModel({ ollamaModel, prompt, mockEnvName = "FF5_LOCAL_FILEOPS_MOCK_RESPONSE" }) {
  if (process.env[mockEnvName]) {
    return {
      ok: true,
      mocked: true,
      mock_env: mockEnvName,
      raw: process.env[mockEnvName],
      duration_ms: 0,
      usage: {
        input_tokens: null,
        output_tokens: null,
      },
    };
  }

  const response = await postJson(`${OLLAMA_BASE_URL}/api/generate`, {
    model: ollamaModel,
    prompt,
    stream: false,
    format: "json",
    options: {
      temperature: 0,
      num_ctx: 8192,
    },
  });

  if (!response.ok) {
    throw new Error(`ollama generate failed: status=${response.statusCode || "n/a"} ${response.error || response.body || ""}`.trim());
  }

  return {
    ok: true,
    mocked: false,
    mock_env: null,
    raw: response.json?.response || "",
    duration_ms: Number.isInteger(response.json?.total_duration) ? Math.round(response.json.total_duration / 1_000_000) : null,
    usage: {
      input_tokens: Number.isInteger(response.json?.prompt_eval_count) ? response.json.prompt_eval_count : null,
      output_tokens: Number.isInteger(response.json?.eval_count) ? response.json.eval_count : null,
    },
    ollama_done: response.json?.done === true,
    done_reason: response.json?.done_reason || null,
  };
}

async function main() {
  const startedAt = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  const evidenceDir = path.resolve(opts["evidence-dir"] || process.cwd());
  fs.mkdirSync(evidenceDir, { recursive: true });

  const baseReport = {
    type: "ff5-local-fileops-runner",
    model_id: opts["model-id"] || null,
    ollama_model: opts["ollama-model"] || null,
    lane: opts.lane || null,
    task_packet: opts["task-packet"] || null,
    target_repo: opts["target-repo"] || null,
    evidence_dir: evidenceDir,
  };

  try {
    if (!opts["ollama-model"]) {
      throw new Error("--ollama-model is required");
    }
    if (!opts["target-repo"]) {
      throw new Error("--target-repo is required");
    }

    const targetRepo = path.resolve(opts["target-repo"]);
    if (!fs.existsSync(targetRepo) || !fs.statSync(targetRepo).isDirectory()) {
      throw new Error(`target repo is not a directory: ${targetRepo}`);
    }

    const tags = process.env.FF5_LOCAL_FILEOPS_MOCK_RESPONSE
      ? { ok: true, statusCode: 200, json: { models: [{ name: opts["ollama-model"] }] }, mocked: true }
      : await getJson(`${OLLAMA_BASE_URL}/api/tags`);
    const models = Array.isArray(tags.json?.models) ? tags.json.models : [];
    const modelAvailable = models.some((item) => item.name === opts["ollama-model"] || item.model === opts["ollama-model"]);
    if (!tags.ok || !modelAvailable) {
      const report = {
        ...baseReport,
        status: "BLOCKED",
        ollama: {
          reachable: tags.ok,
          mocked: Boolean(tags.mocked),
          status_code: tags.statusCode,
          model_available: modelAvailable,
          error: tags.error || null,
        },
        reason: modelAvailable
          ? "Ollama probe failed."
          : "Ollama did not report the requested local model. Refusing to run local lane.",
        duration_ms: Date.now() - startedAt,
        usage: {
          input_tokens: null,
          output_tokens: null,
        },
      };
      writeJson(path.join(evidenceDir, "local-runner-blocked.json"), report);
      process.stdout.write(`${JSON.stringify(report)}\n`);
      process.exitCode = 2;
      return;
    }

    const packet = readPacket(path.resolve(opts["task-packet"] || ""));
    const resolvedPacket = {
      ...packet,
      target_repo: resolvePacketPathValue(packet.target_repo, { targetRepo, evidenceDir }),
      evidence_dir: resolvePacketPathValue(packet.evidence_dir, { targetRepo, evidenceDir }),
    };

    // Mechanical grounding enforcement (item 2): citation before any significant (file) action.
    // This is not advisory — packets declaring allowed_files (edits) must carry discovery_evidence
    // from researcher / memory-search. Small models cannot proceed without it.
    if (resolvedPacket.allowed_files?.length > 0 &&
        (!resolvedPacket.discovery_evidence || resolvedPacket.discovery_evidence.length === 0)) {
      throw new Error("Grounding required before any file operations: task packet must include discovery_evidence (citations from 2_RECALL/memory-search or 3_RESEARCH) when allowed_files are present.");
    }

    const allowed = loadAllowedFiles({ packet: resolvedPacket, targetRepo });
    const forbidden = validateForbiddenFiles({ packet: resolvedPacket, targetRepo, allowed });
    const prompt = buildPrompt({ packet: resolvedPacket, allowed, forbidden });

    writeJson(path.join(evidenceDir, "local-runner-request.json"), {
      schema_version: "1.0.0",
      model_id: opts["model-id"] || null,
      ollama_model: opts["ollama-model"],
      lane: opts.lane || null,
      task_packet: path.resolve(opts["task-packet"]),
      target_repo: targetRepo,
      allowed_files: [...allowed.values()].map((file) => ({
        path: file.path,
        state: file.state,
        exists: file.exists,
        chars: file.content.length,
      })),
      forbidden_files: forbidden,
      prompt_chars: prompt.length,
      mocked: Boolean(process.env.FF5_LOCAL_FILEOPS_MOCK_RESPONSE),
    });

    const modelResponse = await callModel({ ollamaModel: opts["ollama-model"], prompt });
    const parsed = await parseModelProposalWithRepair({
      modelResponse,
      ollamaModel: opts["ollama-model"],
      prompt,
      evidenceDir,
    });
    const proposal = parsed.proposal;

    const applyResult = validateAndApplyOperations({ proposal, allowed, evidenceDir });
    const status = applyResult.status === "PASS" ? "PASS" : "BLOCKED";
    const report = {
      ...baseReport,
      status,
      reason: applyResult.reason,
      operations: applyResult.operations,
      duration_ms: parsed.response.duration_ms ?? Date.now() - startedAt,
      usage: parsed.response.usage,
      repair_loops: parsed.repair_loops,
      parse_repair: parsed.parse_repair,
      ollama: {
        reachable: true,
        mocked: parsed.response.mocked,
        model_available: true,
      },
    };
    writeJson(path.join(evidenceDir, "local-runner-result.json"), report);
    process.stdout.write(`${JSON.stringify(report)}\n`);
    process.exitCode = status === "PASS" ? 0 : 2;
  } catch (error) {
    const report = {
      ...baseReport,
      status: "BLOCKED",
      reason: error.message,
      duration_ms: Date.now() - startedAt,
      diagnostic_artifacts: existingDiagnosticArtifacts(evidenceDir),
      usage: {
        input_tokens: null,
        output_tokens: null,
      },
    };
    writeJson(path.join(evidenceDir, "local-runner-blocked.json"), report);
    process.stdout.write(`${JSON.stringify(report)}\n`);
    process.exitCode = 2;
  }
}

function existingDiagnosticArtifacts(evidenceDir) {
  return [
    RAW_RESPONSE_FILE,
    "local-runner-response.json",
    "local-runner-repair-raw-response.txt",
    "local-runner-repair-response.json",
  ]
    .map((file) => path.join(evidenceDir, file))
    .filter((file) => fs.existsSync(file));
}

main();
