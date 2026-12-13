// 让模型用中文思考 —— 设置页半边。
//
// 这一页的存在本身就是证明：插件被内核拒了，这一页就不会出现。
// 页面再显示三件事：开关是否生效、宿主插件跑了多久、这一页活了多久。
// 数据走宿主开的小接口，和 dsh-senses 用的是同一条路。

window.__ModuleLoader__.load({
  id: 'dsh-cn-think',
  factory(require) {
    const ID = 'dsh-cn-think'
    const NS = 'zh-thinking'

    let react
    try {
      react = require('react')
    } catch (err) {
      console.error('[dsh-cn-think] 拿不到 react，设置页跳过', err)
      return { name: ID, inject: [], apply() {} }
    }

    const h = react.createElement
    const useState = react.useState
    const useEffect = react.useEffect
    const useRef = react.useRef

    // ---------- 找到宿主 HTTP 服务 ----------
    function findBase() {
      try {
        const origin = String(location.origin)
        if (origin.indexOf('http') === 0) return origin
      } catch {
        /* ignore */
      }
      const seen = new Set()
      const walk = (value, depth) => {
        if (depth > 6) return null
        if (typeof value === 'string') {
          return /^https?:\/\/127\.0\.0\.1:\d+/.test(value) ? value.replace(/\/+$/, '') : null
        }
        if (value === null || typeof value !== 'object') return null
        if (seen.has(value)) return null
        seen.add(value)
        for (const key of Object.keys(value)) {
          const hit = walk(value[key], depth + 1)
          if (hit) return hit
        }
        return null
      }
      try {
        return walk(window.__DSH_BOOT__, 0)
      } catch {
        return null
      }
    }

    async function call(path, init) {
      const base = findBase()
      const urls = base ? [`/dsh-cn-think${path}`, `${base}/dsh-cn-think${path}`] : [`/dsh-cn-think${path}`]
      let lastErr = null
      for (const url of urls) {
        try {
          const res = await fetch(url, init)
          const text = await res.text()
          let json = null
          try {
            json = text ? JSON.parse(text) : null
          } catch {
            throw new Error(`接口返回的不是 JSON：${text.slice(0, 120)}`)
          }
          if (!res.ok) throw new Error((json && json.error) || `HTTP ${res.status}`)
          return json
        } catch (err) {
          lastErr = err
        }
      }
      throw new Error(`接口连不上（${lastErr && lastErr.message ? lastErr.message : '未知原因'}）`)
    }

    // ---------- 样式 ----------
    const S = {
      wrap: { display: 'flex', flexDirection: 'column', gap: 14, padding: '4px 2px 24px' },
      title: { fontSize: 14, fontWeight: 600 },
      hint: { fontSize: 12, opacity: 0.62, lineHeight: 1.65 },
      card: {
        border: '1px solid rgba(127,127,127,.22)',
        borderRadius: 10,
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      },
      row: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
      badge: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 12,
        borderRadius: 999,
        padding: '3px 10px',
        border: '1px solid rgba(127,127,127,.28)',
      },
      dot: { width: 7, height: 7, borderRadius: 999, display: 'inline-block' },
      kv: { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 12px', fontSize: 12 },
      k: { opacity: 0.6 },
      switch: {
        width: 40,
        height: 22,
        borderRadius: 999,
        border: '1px solid rgba(127,127,127,.35)',
        position: 'relative',
        cursor: 'pointer',
        flex: '0 0 auto',
        transition: 'background .15s',
      },
      knob: {
        position: 'absolute',
        top: 2,
        width: 16,
        height: 16,
        borderRadius: 999,
        background: '#fff',
        boxShadow: '0 1px 2px rgba(0,0,0,.25)',
        transition: 'left .15s',
      },
      warn: { color: '#c2410c' },
      bad: { color: '#dc2626' },
      ok: { color: '#16a34a' },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11, wordBreak: 'break-all' },
    }

    function clock(ms) {
      const total = Math.max(0, Math.floor(ms / 1000))
      const m = Math.floor(total / 60)
      const s = total % 60
      return `${m} 分 ${String(s).padStart(2, '0')} 秒`
    }

    function statusOf(s) {
      if (!s) return { text: '正在读取…', color: '#888' }
      if (!s.enabled) return { text: '已关闭', color: '#d97706', note: '下一条消息起不再注入中文思考要求。' }
      if (!s.promptReady) return { text: '未生效', color: '#dc2626', note: s.promptReason || '宿主没有就绪。' }
      if (!s.sectionActive) return { text: '未生效', color: '#dc2626', note: s.promptReason || '提示段落没有注册成功。' }
      return { text: '已生效', color: '#16a34a', note: '新的系统提示会在下一条消息组装时带上这段中文要求。' }
    }

    function Section() {
      const [state, setState] = useState(null)
      const [error, setError] = useState(null)
      const [busy, setBusy] = useState(false)
      const [pageMs, setPageMs] = useState(0)
      const [tick, setTick] = useState(0)
      const mounted = useRef(Date.now())

      useEffect(() => {
        let alive = true
        const load = async () => {
          try {
            const data = await call('/api/state')
            if (alive) {
              setState(data)
              setError(null)
            }
          } catch (err) {
            if (alive) setError(err && err.message ? err.message : String(err))
          }
        }
        load()
        const poll = setInterval(load, 15000)
        const beat = setInterval(() => {
          setPageMs(Date.now() - mounted.current)
          setTick((n) => n + 1)
        }, 1000)
        return () => {
          alive = false
          clearInterval(poll)
          clearInterval(beat)
        }
      }, [])

      const toggle = async () => {
        if (!state || busy) return
        setBusy(true)
        try {
          const next = await call('/api/state', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-dsh-cn-think': '1' },
            body: JSON.stringify({ enabled: !state.enabled }),
          })
          setState(next)
          setError(null)
        } catch (err) {
          setError(err && err.message ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      const st = statusOf(state)

      return h(
        'div',
        { style: S.wrap },
        h(
          'div',
          { style: S.row },
          h('span', { style: { ...S.badge, borderColor: st.color, color: st.color } }, h('span', { style: { ...S.dot, background: st.color } }), st.text),
          error ? h('span', { style: { ...S.badge, color: '#dc2626' } }, '接口读不到') : null,
        ),
        h(
          'div',
          { style: S.card },
          h('div', { style: S.title }, '中文思考'),
          h('div', { style: S.hint }, '提示：能看见这一页，说明内核已经接受并加载了这个插件。'),
          h(
            'div',
            { style: S.row },
            h(
              'div',
              {
                role: 'switch',
                'aria-checked': Boolean(state && state.enabled),
                'aria-label': '启用中文思考',
                tabIndex: 0,
                style: { ...S.switch, background: state && state.enabled ? '#16a34a' : 'rgba(127,127,127,.35)', opacity: busy ? 0.6 : 1 },
                onClick: toggle,
                onKeyDown: (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    toggle()
                  }
                },
              },
              h('span', { style: { ...S.knob, left: state && state.enabled ? 20 : 2 } }),
            ),
            h('span', { style: { fontSize: 13 } }, state && state.enabled ? '已开启' : '已关闭'),
            h('span', { style: S.hint }, busy ? '保存中…' : '改动立即保存'),
          ),
          h('div', { style: S.hint }, st.note || ''),
          h(
            'div',
            { style: S.hint },
            error
              ? `读不到宿主接口：${error}。可能是这一版没有本机服务，或者插件被停用了。`
              : '开关即时生效：下一条消息组装系统提示时就会用新设置。',
          ),
        ),
        h(
          'div',
          { style: S.card },
          h('div', { style: S.title }, '运行状态'),
          h(
            'div',
            { style: S.kv },
            h('span', { style: S.k }, '本次页面已加载'),
            h('span', { style: S.mono }, clock(pageMs)),
            h('span', { style: S.k }, '宿主插件已运行'),
            h('span', { style: S.mono }, state ? clock(state.uptimeMs + (tick ? 0 : 0)) : '—'),
            h('span', { style: S.k }, '提示段落'),
            h('span', { style: state && state.sectionActive ? S.ok : S.warn }, state ? (state.sectionActive ? '已注册' : '未注册') : '—'),
            h('span', { style: S.k }, 'systemPrompt 服务'),
            h('span', { style: state && state.promptReady ? S.ok : S.warn }, state ? (state.promptReady ? '就绪' : '缺失') : '—'),
            h('span', { style: S.k }, '插件版本'),
            h('span', { style: S.mono }, state ? `${state.version}（Node ${state.node}）` : '—'),
          ),
          state && state.configFile
            ? h('div', { style: S.hint }, '配置存在 ', h('span', { style: S.mono }, state.configFile), '，想手改直接编辑它也行。')
            : null,
        ),
        h(
          'div',
          { style: S.hint },
          '说明：这条要求写进系统提示，不改变模型自身能力；模型偶尔仍有概率不严格遵守，长上下文被压缩后这一条也不会丢（每次组装都会重新带上）。',
        ),
      )
    }

    const zh = { title: '中文思考', description: '让模型用中文进行思考，并在设置页显示运行状态。' }
    const en = { title: 'Chinese reasoning', description: 'Asks the model to think in Simplified Chinese, with a status page.' }

    function apply(ctx) {
      try {
        if (!ctx || !ctx.slots) {
          console.warn('[dsh-cn-think] ctx.slots 不存在，设置页跳过')
          return
        }
        ctx.inject(['locale'], (localeCtx) => {
          localeCtx.effect(() => localeCtx.locale.register(NS, { zh, en }))
        })
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register({ name: 'settings.section', id: NS, order: 26, label: () => '中文思考' }, Section),
        )
      } catch (err) {
        console.error('[dsh-cn-think] 注册设置页失败', err)
      }
    }

    return { name: ID, inject: ['slots'], apply }
  },
})
