#!/usr/bin/env node
/**
 * Imports the three versioned n8n workflow JSON files into a running local n8n
 * instance through the public REST API, wires up the Mailpit SMTP credential and
 * the Error Trigger workflow, and activates the workflows.
 *
 * Usage:
 *   node scripts/setup-n8n.mjs
 *
 * Reads from the repo-root .env (never committed):
 *   N8N_BASE_URL        default http://localhost:5678
 *   N8N_API_KEY         n8n Settings → n8n API → Create API key
 *   N8N_SMTP_HOST       default mailpit (inside Docker Compose)
 *   N8N_SMTP_PORT       default 1025
 *
 * No secrets live in the workflow JSON files: SMTP credentials are attached
 * here by id, and signing secrets are read by Code nodes from $env at runtime.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envPath = path.join(root, ".env");

function loadEnv(filePath) {
  const values = {};
  if (!fs.existsSync(filePath)) {
    return values;
  }
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    values[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
  }
  return values;
}

const env = loadEnv(envPath);
const baseUrl = (env.N8N_BASE_URL || "http://localhost:5678").replace(/\/+$/, "");
const apiKey = env.N8N_API_KEY;
if (!apiKey) {
  console.error("Missing N8N_API_KEY in .env — create one in n8n under Settings → n8n API.");
  process.exit(1);
}

async function api(method, endpoint, body) {
  const response = await fetch(`${baseUrl}/api/v1${endpoint}`, {
    method,
    headers: {
      "X-N8N-API-KEY": apiKey,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const detail = data && typeof data === "object" ? data.message || JSON.stringify(data) : String(data);
    throw new Error(`${method} ${endpoint} failed (${response.status}): ${detail}`);
  }
  return data;
}

const CREDENTIAL_NAME = "LendLoop Mailpit SMTP";
const WORKFLOW_FILES = {
  error: "n8n/error-handler.json",
  request: "n8n/request-notification.json",
  overdue: "n8n/overdue-reminders.json",
};

function loadWorkflow(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

async function ensureSmtpCredential() {
  const list = await api("GET", "/credentials?limit=250");
  const existing = (list.data || []).find((credential) => credential.name === CREDENTIAL_NAME && credential.type === "smtp");
  if (existing) {
    console.log(`SMTP credential ready: ${CREDENTIAL_NAME} (${existing.id})`);
    return existing.id;
  }
  const created = await api("POST", "/credentials", {
    name: CREDENTIAL_NAME,
    type: "smtp",
    data: {
      host: env.N8N_SMTP_HOST || "mailpit",
      port: Number(env.N8N_SMTP_PORT || 1025),
      secure: false,
      disableStartTls: true,
      user: "",
      password: "",
    },
  });
  console.log(`SMTP credential created: ${CREDENTIAL_NAME} (${created.id})`);
  return created.id;
}

async function upsertWorkflow(definition) {
  const list = await api("GET", "/workflows?limit=250");
  const existing = (list.data || []).find((workflow) => workflow.name === definition.name);
  const payload = {
    name: definition.name,
    nodes: definition.nodes,
    connections: definition.connections,
    settings: definition.settings,
  };
  if (existing) {
    const updated = await api("PUT", `/workflows/${existing.id}`, payload);
    console.log(`Updated workflow: ${definition.name} (${updated.id})`);
    return updated;
  }
  const created = await api("POST", "/workflows", payload);
  console.log(`Created workflow: ${definition.name} (${created.id})`);
  return created;
}

async function activateWorkflow(id, name) {
  try {
    await api("POST", `/workflows/${id}/activate`);
    console.log(`Activated: ${name}`);
  } catch (error) {
    // n8n 2.x can expose publishing instead of activate depending on the build.
    try {
      await api("POST", `/workflows/${id}/publish`);
      console.log(`Published: ${name}`);
    } catch {
      throw error;
    }
  }
}

async function main() {
  const smtpCredentialId = await ensureSmtpCredential();

  const errorDefinition = loadWorkflow(WORKFLOW_FILES.error);
  const errorWorkflow = await upsertWorkflow(errorDefinition);

  const mainDefinitions = [
    loadWorkflow(WORKFLOW_FILES.request),
    loadWorkflow(WORKFLOW_FILES.overdue),
  ];

  const imported = [];
  for (const definition of mainDefinitions) {
    const patched = {
      ...definition,
      nodes: definition.nodes.map((node) =>
        node.credentials && node.credentials.smtp
          ? { ...node, credentials: { smtp: { id: smtpCredentialId, name: CREDENTIAL_NAME } } }
          : node,
      ),
      settings: { ...definition.settings, errorWorkflow: errorWorkflow.id },
    };
    imported.push(await upsertWorkflow(patched));
  }

  for (const workflow of [errorWorkflow, ...imported]) {
    await activateWorkflow(workflow.id, workflow.name);
  }

  console.log("\nDone. Active workflows:");
  for (const workflow of [errorWorkflow, ...imported]) {
    console.log(`  - ${workflow.name}: ${workflow.id}`);
  }
  console.log("\nWebhook URL registered by n8n (set the Convex env var to your public tunnel + this path):");
  console.log(`  <public-tunnel-url>/webhook/lendloop/request-notification`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
