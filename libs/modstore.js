"use strict";

const fs = require("fs");
const path = require("path");

const FILE = path.resolve(__dirname, "..", "src", "mods.json");
const TAG = "dynamic";

const digits = (value) => String(value || "").split("@")[0].split(":")[0].replace(/\D/g, "");

function read() {
  let raw;
  try {
    raw = fs.readFileSync(FILE, "utf-8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const data = JSON.parse(raw);
  return Array.isArray(data) ? data.filter((entry) => Array.isArray(entry?.ids) && entry.ids.length) : [];
}

function write(entries) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(entries, null, 2));
  fs.renameSync(tmp, FILE);
}

function sync(entries) {
  const fixed = (global.mods || []).filter((mod) => mod[1] !== TAG);
  const dynamic = entries.flatMap((entry) => entry.ids.map((id) => [id, TAG]));
  global.mods.splice(0, global.mods.length, ...fixed, ...dynamic);
}

function load() {
  try {
    sync(read());
  } catch (error) {
    console.error("❌ No se pudo leer src/mods.json:", error.message);
  }
}

function isFixed(ids) {
  return (global.mods || []).some((mod) => mod[1] !== TAG && ids.includes(mod[0]));
}

function find(entries, ids) {
  return entries.filter((entry) => entry.ids.some((id) => ids.includes(id)));
}

function add(ids) {
  const clean = [...new Set(ids.map(digits).filter(Boolean))];
  const entries = read();
  const matches = find(entries, clean);
  const merged = [...new Set([...matches.flatMap((entry) => entry.ids), ...clean])];
  const existed = matches.length > 0 || isFixed(clean);
  const next = [...entries.filter((entry) => !matches.includes(entry)), { ids: merged }];
  write(next);
  sync(next);
  return !existed;
}

function remove(ids) {
  const clean = ids.map(digits).filter(Boolean);
  const entries = read();
  const matches = find(entries, clean);
  if (matches.length) {
    const next = entries.filter((entry) => !matches.includes(entry));
    write(next);
    sync(next);
  }
  return { removed: matches.length > 0, fixed: isFixed(clean) };
}

function list() {
  const fixed = (global.mods || []).filter((mod) => mod[1] !== TAG).map((mod) => ({ ids: [mod[0]], fixed: true }));
  return [...fixed, ...read().map((entry) => ({ ids: entry.ids, fixed: false }))];
}

module.exports = { load, add, remove, list, digits };
