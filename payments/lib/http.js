"use strict";
// Minimal HTTP helpers. Node 22 has global fetch; no dependencies.

const TIMEOUT_MS = 15000;

async function postForm(url, fields, headers = {}) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers },
    body: new URLSearchParams(fields).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { status: res.status, headers: res.headers, text: await res.text() };
}

async function getText(url, headers = {}) {
  const res = await fetch(url, {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { status: res.status, headers: res.headers, text: await res.text() };
}

function basicAuth(user, pass = "") {
  return "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
}

module.exports = { postForm, getText, basicAuth };
