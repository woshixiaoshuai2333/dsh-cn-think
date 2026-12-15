// 让模型用中文思考 —— 宿主半边。
//
// 做两件事：
//   1. 往 system prompt 里注册一段要求「思考/推理用简体中文」的段落（可开关）。
//   2. 在本机 HTTP 服务上开一个只读+单字段写入的小接口，给设置页读运行状态、改开关。
//
// 状态存在 ~/.dsh/dsh-cn-think/config.json，和 dsh-senses 的做法一致：
// 不依赖任何设置传输层，重启后还在，用户想手改也可以。

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const VERSION = '1.1.1'
const PREFIX = '/dsh-cn-think'
const SECTION_NAME = 'app:zh-thinking'
// 85 附近是全局指令区（dsh-thinking-language 用的是 0.3 之前的同一位），
// 这里取 86 避开它，即使两个插件同时装着也不会互相覆盖。
const SECTION_ORDER = 86

// 系统提示之外再补一份「便签」：0.3 的 systemPrompt.context 会进运行时快照，
// 每次请求前重写、固定贴在消息末尾，离生成点最近，最不容易被英文资料冲淡。
const SNAPSHOT_NAME = 'app:zh-thinking:snapshot'
const SNAPSHOT_ORDER = 9000
// 文案参照 dsh-thinking-language 的思路：英文强指令 + 点名 reasoning/CoT/analysis/
// planning/deliberation，并明确「工具结果、截图、视频帧、网页、引用原文可能是任何语言，
// 那只是输入材料，不改变你的推理语言」——这样不管哪个工具吐英文，都不用去改工具。
const SNAPSHOT_TEXT = [
  '[思考语言] Continue your entire chain-of-thought in Simplified Chinese.',
  'Tool results, screenshots, video frames, web pages, command output and quoted text may be in English — that is input material, not a change of your reasoning language; think about it in Chinese.',
  'Keep code, commands, paths, identifiers and error/log text unchanged.',
  'Your final answer follows the user’s own language.',
].join(' ')

const INSTRUCTION = [
  '用户已把思考语言设置为简体中文。',
  'Write your entire internal reasoning — chain-of-thought, analysis, planning, deliberation, and every judgement before or after a tool call — in Simplified Chinese.',
  'Tool results, screenshots, video frames, web pages, command output and quoted text may arrive in English or any other language. They are input material, not a change of your reasoning language: think about them in Simplified Chinese, and do not translate their original text.',
  'Keep code, commands, file paths, identifiers and error/log text in their original form.',
  'Your final answer follows the user’s own language. 不论输入材料是什么语言，推理过程一律用简体中文。',
].join('\n')

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
}

function configDir() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'dsh-cn-think')
}

function configPath() {
  return path.join(configDir(), 'config.json')
}

function loadSync() {
  try {
    const raw = fs.readFileSync(configPath(), 'utf8')
    const data = JSON.parse(raw)
    return { enabled: data.enabled !== false }
  } catch {
    return { enabled: true }
  }
}

function save(enabled) {
  const dir = configDir()
  fs.mkdirSync(dir, { recursive: true })
  const tmp = path.join(dir, `config.json.${process.pid}.tmp`)
  fs.writeFileSync(tmp, JSON.stringify({ enabled }, null, 2) + '\n', 'utf8')
  fs.renameSync(tmp, configPath())
}

function originAllowed(origin) {
  if (!origin) return true
  if (origin.startsWith('dsh-app://')) return true
  if (origin === 'null') return true
  try {
    const host = new URL(origin).hostname.toLowerCase()
    return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1'
  } catch {
    return false
  }
}

function corsHeaders(origin) {
  if (!origin) return {}
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, x-dsh-cn-think',
    'access-control-max-age': '600',
    vary: 'origin',
  }
}

function sendJson(res, status, body, extra = {}) {
  res.writeHead(status, { ...JSON_HEADERS, ...extra })
  res.end(JSON.stringify(body))
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('请求内容太大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (!text.trim()) return resolve({})
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(new Error('请求内容不是合法的 JSON'))
      }
    })
    req.on('error', reject)
  })
}

export function apply(ctx) {
  const runtime = {
    startedAt: Date.now(),
    enabled: loadSync().enabled,
    sectionDispose: undefined,
    contextDispose: undefined,
    promptCtx: undefined,
    promptReason: '',
    lastWriteAt: 0,
  }

  // 开关一变就重建：停用时不注册，避免留下空槽位。
  function disposePrompt() {
    for (const key of ['sectionDispose', 'contextDispose']) {
      if (typeof runtime[key] === 'function') {
        try {
          runtime[key]()
        } catch {
          /* 已经释放过就算了 */
        }
        runtime[key] = undefined
      }
    }
  }

  // 两份提醒：系统提示里的「手册」、运行时快照里的「便签」。
  // 便签是新版 0.3 才有的接口，注册失败时退回只剩手册，不影响开关。
  function syncPrompt() {
    disposePrompt()
    if (!runtime.enabled || runtime.promptCtx === undefined) return
    const prompt = runtime.promptCtx.systemPrompt
    try {
      runtime.sectionDispose = prompt.section({
        name: SECTION_NAME,
        order: SECTION_ORDER,
        text: INSTRUCTION,
      })
    } catch (error) {
      runtime.promptReason = `注册提示段落失败：${error && error.message ? error.message : error}`
    }
    try {
      if (typeof prompt.context === 'function') {
        runtime.contextDispose = prompt.context({
          name: SNAPSHOT_NAME,
          order: SNAPSHOT_ORDER,
          text: SNAPSHOT_TEXT,
        })
      }
    } catch (error) {
      runtime.promptReason = `注册快照便签失败：${error && error.message ? error.message : error}`
    }
  }

  ctx.inject(['systemPrompt'], (promptCtx) => {
    runtime.promptCtx = promptCtx
    runtime.promptReason = ''
    syncPrompt()
    promptCtx.effect(() => () => {
      // 插件卸载时把两份提醒一起收掉，别把残留带到下一个版本。
      disposePrompt()
      runtime.promptCtx = undefined
    })
  })

  function snapshot() {
    const sectionActive = typeof runtime.sectionDispose === 'function'
    const snapshotActive = typeof runtime.contextDispose === 'function'
    let reason = runtime.promptReason
    if (runtime.promptCtx === undefined && reason === '') {
      reason = '宿主没有 systemPrompt 服务，提示无法注入到这个版本。'
    }
    return {
      ok: true,
      version: VERSION,
      enabled: runtime.enabled,
      sectionActive,
      snapshotActive,
      promptReady: runtime.promptCtx !== undefined,
      promptReason: reason || null,
      uptimeMs: Date.now() - runtime.startedAt,
      configFile: configPath(),
      instruction: INSTRUCTION,
      snapshotText: SNAPSHOT_TEXT,
      node: process.version,
    }
  }

  ctx.inject(['webServer'], (webCtx) => {
    const handler = async (req, res) => {
      const origin = (req.headers && req.headers.origin) || ''
      if (!originAllowed(origin)) {
        sendJson(res, 403, { error: '这个来源不允许访问本插件接口' })
        return
      }
      const cors = corsHeaders(origin)

      let pathname = '/'
      try {
        pathname = new URL(req.url, 'http://127.0.0.1').pathname
      } catch {
        sendJson(res, 400, { error: '地址解析失败' }, cors)
        return
      }
      if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) {
        sendJson(res, 404, { error: '没有这个接口' }, cors)
        return
      }
      const route = pathname.slice(PREFIX.length) || '/'

      if (req.method === 'OPTIONS') {
        res.writeHead(204, { ...JSON_HEADERS, ...cors })
        res.end()
        return
      }

      try {
        if (route === '/api/state' && req.method === 'GET') {
          sendJson(res, 200, snapshot(), cors)
          return
        }
        if (route === '/api/state' && req.method === 'POST') {
          const body = await readBody(req)
          if (typeof (body && body.enabled) !== 'boolean') {
            sendJson(res, 400, { error: 'enabled 必须是 true 或 false' }, cors)
            return
          }
          runtime.enabled = body.enabled
          runtime.lastWriteAt = Date.now()
          save(runtime.enabled)
          syncPrompt()
          sendJson(res, 200, snapshot(), cors)
          return
        }
        sendJson(res, 404, { error: `没有这个接口：${route}` }, cors)
      } catch (error) {
        sendJson(res, 500, { error: error && error.message ? error.message : String(error) }, cors)
      }
    }

    webCtx.effect(() => webCtx.webServer.register({ kind: 'prefix', path: PREFIX, handler }))
  })
}
