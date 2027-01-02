"use strict";

const fs = require("fs");
const path = require("path");

const DIR = path.resolve(__dirname, "..", "src", "welcome");
const TYPES = ["image", "video"];

function file(chatId, type) {
  return path.join(DIR, `${String(chatId).replace(/[^0-9]/g, "")}.${type}`);
}

function remove(chatId) {
  for (const type of TYPES) fs.rmSync(file(chatId, type), { force: true });
}

function save(chatId, type, buffer) {
  fs.mkdirSync(DIR, { recursive: true });
  remove(chatId);
  fs.writeFileSync(file(chatId, type), buffer);
}

function get(chatId) {
  const type = TYPES.find((name) => fs.existsSync(file(chatId, name)));
  if (!type) return null;
  const buffer = fs.readFileSync(file(chatId, type));
  return type === "video" ? { video: buffer, gifPlayback: true } : { image: buffer };
}

module.exports = { save, get, remove };
