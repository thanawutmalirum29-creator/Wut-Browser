'use strict'
function node(tag, text, style) {
  const el = document.createElement(tag)
  if (text != null) el.textContent = text
  if (style) el.className = style
  return el
}

function choices(select, options) {
  const current = select.value
  select.replaceChildren(...options.map(([value, label]) => new Option(label, value)))
  if (options.some(([value]) => String(value) === current)) select.value = current
}

function createManager() {
  const storage = 'wut.cloud.pool.v1'
  const hosts = new Map()
  const pricing = new Map()
  const directory = new Map(cloudProviders.map(p => [p[0], p]))
  const fields = { name: 'machineName', provider: 'provider', account: 'accountName', region: 'region', pool: 'poolName' }
  const status = text => { $('fleetStatus').textContent = text }
  const auto = t('Auto', 'อัตโนมัติ')
  let editing
  let generation = 0
  let pending = false
  let refreshing
  function publicInfo(h) {
    const result = { origin: serverOrigin(h.origin), favorite: h.favorite === true }
    for (const name of Object.keys(fields)) result[name] = String(h[name] ?? '').trim().slice(0, 80)
    if (Number.isFinite(h.rate) && h.rate >= 0) {
      result.rate = h.rate
      result.asOf = String(h.asOf)
    }
    return result
  }
  try {
    for (const entry of JSON.parse(localStorage.getItem(storage) ?? '[]')) {
      const h = publicInfo(entry)
      hosts.set(h.origin, h)
    }
  } catch { /* Optional storage. */ }
  function persist() {
    try {
      localStorage.setItem(storage, JSON.stringify([...hosts.values()].filter(h => h.origin.startsWith('https:')).map(publicInfo)))
    } catch { status(t('Changes kept in memory only.', 'เก็บการเปลี่ยนแปลงในหน่วยความจำเท่านั้น')) }
  }
  function updateDirectory(update, catalog) {
    // Only labels and help text are accepted from remote directories.
    if (Array.isArray(catalog)) for (const row of catalog) {
      if (!Array.isArray(row) || row.length < 2 || row.length > 4 ||
          !row.every(text => typeof text === 'string' && text.length <= 128 && !/\p{C}/u.test(text))) continue
      if (!directory.has(row[0])) directory.set(row[0], row)
    }
    for (const label of update?.providers ?? []) {
      if (!directory.has(label)) directory.set(label, [label, 'Manual'])
    }
    $('providers').replaceChildren(...[...directory.keys()].map(value => new Option(value, value)))
  }
  function lookup() {
    const query = $('findProvider').value.trim().toLowerCase()
    const list = $('providerResults')
    list.replaceChildren()
    for (const [name, kind, site, docs, provider] of directory.values()) {
      if (!(name + ' ' + kind).toLowerCase().includes(query)) continue
      const item = node('div', null, 'directoryItem')
      item.append(node('b', name), node('small', kind + ' · ' + (provider ? provider === 'digitalocean' ?
        t('Native read only', 'Native อ่านอย่างเดียว') : 'Native API' : kind === 'Manual' ? 'Manual' : 'Generic')))
      item.append(node('small', [site, docs].filter(Boolean).map(d => 'https://' + d).join(' · ') || 'HTTPS + WebRTC'))
      item.append(button(t('Connect', 'เชื่อมต่อ'), () => login({ provider: name })))
      list.append(item)
    }
  }
  $('findProvider').oninput = lookup
  $('directory').ontoggle = lookup
  updateDirectory()
  const profile = origin => hosts.get(origin)
  let draft
  function login(h = {}) {
    draft = h
    close()
    $('change').click()
    selectServer(embedded || h.origin !== location.origin)
    $('host').value = h.origin ?? ''
    $('usePin').checked = false
    $('usePin').onchange()
    $(h.origin ? 'key' : 'host').focus()
  }
  function open() {
    $('manager').hidden = false
    $('welcome').hidden = true
    $('key').value = ''
    status('')
    render()
    refresh()
    window.scrollTo(0, 0)
  }
  function close() {
    $('manager').hidden = true
    $('welcome').hidden = false
    $('editHost').hidden = true
    $('adminKey').value = ''
    editing = null
    window.scrollTo(0, 0)
  }
  $('manageOpen').onclick = open
  $('manageClose').onclick = close
  $('addHost').onclick = () => login()
  $('openController').onclick = () => {
    $('controller').hidden = !$('controller').hidden
    $('adminKey').value = ''
  }

  function edit(h) {
    editing = h
    $('editTitle').textContent = h.origin
    for (const [name, id] of Object.entries(fields)) $(id).value = h[name] || ''
    if (!$('machineName').value) $('machineName').value = new URL(h.origin).host
    if (!$('provider').value) $('provider').value = 'Custom HTTPS'
    $('price').value = h.rate ?? ''
    $('editHost').hidden = false
    $('machineName').focus()
  }
  $('join').onclick = () => {
    const h = profile(account.origin) ?? (draft && (!draft.origin || draft.origin === account.origin) ? draft : {})
    open()
    edit({ ...h, ...account })
    draft = null
  }
  $('cancelEdit').onclick = () => { editing = null; $('editHost').hidden = true }
  $('editHost').onsubmit = event => {
    event.preventDefault()
    if (!editing) return
    const h = { ...editing }
    for (const [name, id] of Object.entries(fields)) h[name] = $(id).value.trim()
    if (!h.name || !h.provider) return
    const rate = $('price').valueAsNumber
    if (rate !== h.rate) h.asOf = new Date().toISOString()
    h.rate = Number.isFinite(rate) ? rate : null
    hosts.set(h.origin, h)
    $('cancelEdit').click()
    persist()
    render()
    check(h).then(render)
  }

  function disconnect(h, remove) {
    if (account?.origin === h.origin) $('change').click()
    if (editing?.origin === h.origin) $('cancelEdit').click()
    h.key = h.health = h.error = null
    if (remove) { hosts.delete(h.origin); persist() }
    render()
  }
  const priceFor = h => pricing.get(h.origin) ?? (h.rate != null ? { hourly: h.rate, asOf: h.asOf } : null)
  async function check(h) {
    if (!h.key) return
    const key = h.key
    const begin = performance.now()
    const n = h.round = (h.round ?? 0) + 1
    try {
      const data = await post(h.origin, 'health', key)
      if (h.key !== key || n !== h.round) return
      if (data.serverId !== h.origin || !Array.isArray(data.games) || !Array.isArray(data.running) ||
          !Array.isArray(data.machine?.gpus) || !Number.isFinite(data.ageMs)) throw new Error('identity')
      h.ping = Math.round(performance.now() - begin)
      h.checked = Date.now()
      data.ageMs += h.ping
      h.health = data
      h.error = null
      updateDirectory(playerUpdate(data))
    } catch (error) {
      if (h.key !== key || n !== h.round) return
      h.health = null
      h.error = error.message === '404' ? t('Legacy host · use Show games', 'เครื่องรุ่นเดิม · ใช้ดูเกมบนเซิร์ฟเวอร์') : explain(error)
      if (error.message === '401') h.key = null
    }
  }
  function refresh() {
    if (refreshing) return refreshing
    return refreshing = Promise.all([...hosts.values()].map(check)).then(render).finally(() => { refreshing = null })
  }
  $('refreshHosts').onclick = refresh
  const poolHosts = () => [...hosts.values()].filter(h => h.health && (!$('poolChoice').value || h.pool === $('poolChoice').value))
  function games() {
    const manual = $('strategy').value === 'manual'
    $('manualBox').hidden = !manual
    const items = poolHosts()
    choices($('manualHost'), items.map(h => [h.origin, h.name + ' · ' + new URL(h.origin).host]))
    const all = new Map()
    for (const h of items) {
      if (manual && h.origin !== $('manualHost').value) continue
      for (const g of h.health.games) all.set(g.id, g.title)
    }
    choices($('poolGame'), [...all.entries()])
  }
  for (const id of ['poolChoice', 'strategy', 'manualHost']) $(id).onchange = games
  choices($('poolHeight'), [[0, auto], ...heights.map(n => [n, n + 'p'])])
  choices($('poolFps'), [[0, auto], ...rates.map(n => [n, n])])

  function card(h) {
    const item = node('article', null, 'machine')
    const head = node('div', null, 'machineHead')
    const star = button(h.favorite ? '★' : '☆', () => { h.favorite = !h.favorite; persist(); render() })
    star.setAttribute('aria-label', t('Favorite ', 'เครื่องโปรด ') + h.name)
    star.setAttribute('aria-pressed', String(!!h.favorite))
    const title = node('div')
    title.append(node('b', h.name), node('small', [h.provider, h.account, h.region, h.pool].filter(Boolean).join(' / ')))
    head.append(node('i', h.provider.slice(0, 2).toUpperCase()), title, star)
    item.append(head, node('small', h.origin))
    const data = h.health
    if (data) {
      const m = data.machine
      const g = m.gpus[0]
      const state = !data.ready || Date.now() - h.checked + data.ageMs > 20000 ? t('Unavailable', 'ไม่พร้อม') : data.unbounded ? t('Ready', 'พร้อม') : data.limit == null ? t('Manual only', 'เลือกเองเท่านั้น') :
        data.playing + data.reserved < data.limit ? t('Ready', 'พร้อม') : t('Full', 'เต็ม')
      const info = node('div', null, 'metrics')
      const cost = priceFor(h)
      const link = data.running.map(s => s.stream?.bandwidthKbps).filter(Number.isFinite)
      for (const [key, value] of [
        ['Runtime', state], ['OS', [m.platform,m.arch].filter(Boolean).join(' ') || '—'], ['HTTP', h.ping + ' ms'], ['CPU', m.cores + ' · ' + (m.cpuPercent ?? '—') + '%'],
        [t('RAM free / total', 'RAM ว่าง / รวม'), m.freeMiB + ' / ' + m.totalMiB + ' MiB'],
        ['GPU', g ? g.name + ' · ' + (g.load ?? '—') + '%' : '—'],
        [t('VRAM free / total', 'VRAM ว่าง / รวม'), g ? (g.freeMiB ?? '—') + ' / ' + (g.totalMiB ?? '—') + ' MiB' : '—'],
        ['WebRTC', link.length ? Math.min(...link) + ' kbps' : '—'],
        [t('Games', 'เกม'), data.playing + ' / ' + (data.unbounded ? '∞' : data.limit ?? '—')],
        [t('Estimate USD/h', 'ประมาณ USD/ชม.'), cost?.hourly ?? '—'],
        [t('Active time USD (est.)', 'ประมาณ USD ช่วงมีเกม'), cost?.hourly != null && Number.isFinite(data.activeSeconds)
          ? (cost.hourly * data.activeSeconds / 3600).toFixed(4) : '—'],
        [t('Estimate USD/day', 'ประมาณ USD/วัน'), cost?.hourly != null ? (cost.hourly * 24).toFixed(3) : '—']
      ]) {
        const cell = node('div')
        cell.append(node('small', key), node('b', value))
        info.append(cell)
      }
      item.append(info)
      if (cost?.asOf) item.append(node('small', t('Price checked ', 'ตรวจราคา ') + new Date(cost.asOf).toLocaleString()))
      if (data.running.length) item.append(node('p', data.running.map(s => s.game).join(' · ')))
    } else item.append(node('p', h.error || (h.key ? t('Checking…', 'กำลังตรวจ…') : t('Disconnected', 'ยังไม่เชื่อมต่อ'))))
    const row = node('div', null, 'actions')
    row.append(button(t('Edit', 'แก้ไข'), () => edit(h)))
    if (!h.key) row.append(button(t('Connect', 'เชื่อมต่อ'), () => login(h)))
    else {
      row.append(button(t('Games', 'ดูเกม'), () => {
        close()
        showCatalog({ origin: h.origin, key: h.key }, h.health)
      }), button(t('Disconnect', 'ตัดการเชื่อมต่อ'), () => disconnect(h, false)))
    }
    row.append(button(t('Forget', 'ลบรายการ'), () => disconnect(h, true)))
    item.append(row)
    return item
  }
  $('machineFilter').oninput = $('maxRate').oninput = render
  function render() {
    const items = [...hosts.values()].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite))
    const pools = [...new Set(items.map(h => h.pool).filter(Boolean))]
    $('pools').replaceChildren(...pools.map(v => new Option(v, v)))
    choices($('poolChoice'), [['', t('All pools', 'ทุกกลุ่ม')], ...pools.map(v => [v, v])])
    $('hostCount').textContent = t('Hosts', 'เครื่อง') + ' · ' + items.length
    $('emptyFleet').hidden = !!items.length
    const query = $('machineFilter').value.toLowerCase().trim()
    const limit = $('maxRate').valueAsNumber
    $('hostList').replaceChildren(...items.filter(h => {
      const m = h.health?.machine
      const cost = priceFor(h)?.hourly
      const terms = [h.name,h.origin,h.provider,h.account,h.region,h.pool,m?.platform,m?.arch,
        m?.cores,...(m?.gpus ?? []).map(g => g.name),h.health?.protocol?.runtime].join(' ').toLowerCase()
      return terms.includes(query) && (!Number.isFinite(limit) || (cost != null && cost <= limit))
    }).map(card))
    $('dispatch').hidden = !items.some(h => h.health)
    games()
  }
  $('dispatchGame').onclick = async () => {
    if (connecting || pending || !$('poolGame').value) return
    pending = true
    const request = { game: $('poolGame').value, mode: $('strategy').value, manual: $('manualHost').value,
      pool: $('poolChoice').value, height: Number($('poolHeight').value), fps: Number($('poolFps').value) }
    const epoch = generation
    busy(true)
    status(t('Checking capacity…', 'กำลังตรวจทรัพยากร…'))
    try {
      await refresh()
      const candidates = poolHosts().map(h => {
        const stream = order.find(s => s.origin === h.origin)
        return { ...h, cost: priceFor(h), rtt: Number.isFinite(stream?.rtt) ? stream.rtt : null,
          loss: Number(stream?.loss) || 0 }
      })
      for (const h of rankHosts(candidates, request)) {
        if (epoch !== generation || disposed || h.key !== profile(h.origin)?.key) return
        const game = h.health.games.find(g => g.id === request.game)
        let lease
        try { lease = (await post(h.origin, 'reserve', h.key, { game: game.id })).lease } catch { continue }
        if (!lease || disposed || epoch !== generation) continue
        busy(false)
        close()
        $('withAudio').checked = $('poolAudio').checked
        $('poolAudio').checked = false
        return await start(game, h, lease, request)
      }
      status(t('No eligible host. Check the pool, quality and session limits.', 'ไม่มีเครื่องพร้อม ตรวจกลุ่ม คุณภาพ และเพดานเซสชัน'))
    } finally {
      pending = false
      if (connecting && !disposed) busy(false)
    }
  }
  const admin = cloudAccounts({ login, price(origin, value) {
    if (origin && value) pricing.set(origin, value)
    else if (!origin) pricing.clear()
    render()
  } })
  function reset() {
    generation++
    admin.reset()
    for (const h of hosts.values()) h.key = h.health = h.error = null
    editing = draft = null
    $('manager').hidden = true
    $('welcome').hidden = false
    $('editHost').hidden = true
    $('controller').hidden = true
    $('hostList').replaceChildren()
  }
  setInterval(() => {
    if (!$('manager').hidden && !document.hidden && !connecting && !$('hostList').contains(document.activeElement)) refresh()
  }, 15000)
  return { reset, updateDirectory, close, login, profile }
}
