/*
 * 把一段 C 源码包装成能直接在 Compiler Explorer 打开的链接。
 * 官方做法：GET https://godbolt.org/clientstate/<base64(JSON 状态)>
 * 状态里指定 language / source / compiler / 编译参数。
 */

export const GODBOLT_COMPILER = "cg162"; // x86-64 gcc 16.2
export const GODBOLT_ARGS = "-Wall -Wextra -std=c11";

export function godboltUrl(code) {
  const state = {
    sessions: [{
      id: 1,
      language: "c",
      source: code,
      compilers: [{
        id: GODBOLT_COMPILER,
        options: { userArguments: GODBOLT_ARGS, filters: {} }
      }]
    }]
  };
  const json = JSON.stringify(state);
  // 先按 UTF-8 转字节再做 base64，避免中文注释让 btoa 抛异常
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = btoa(bin).replace(/=+$/, ""); // 去掉尾部 =，URL 更短且服务端接受
  return "https://godbolt.org/clientstate/" + encodeURIComponent(b64);
}

/** 反向解码，仅用于校验链接里确实是这段源码。 */
export function decodeGodboltUrl(url) {
  const b64 = decodeURIComponent(url.replace(/^.*\/clientstate\//, ""));
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}
