'use strict'
function cloudAccounts({ login, price }) {
  let admin
  let accounts = []
  let serial = 0
  let writing = false
  const output = $('nativeList')
  const message = value => { $('adminStatus').textContent = value }
  const labels = {
    list: t('Machines', 'เครื่อง'), types: t('CPU / GPU types', 'รุ่น CPU / GPU'), regions: t('Regions', 'ภูมิภาค'),
    quota: t('Quota', 'โควตา'), billing: t('Billing data', 'ข้อมูลเรียกเก็บเงิน'),
    start: t('Start', 'เปิดเครื่อง'), restart: t('Restart', 'เริ่มใหม่'), stop: t('Stop', 'หยุดเครื่อง'),
    delete: t('Delete', 'ลบเครื่อง'), create: t('Create', 'สร้างเครื่อง')
  }
  const errors = {
    budget: t('Check the daily and monthly budgets.', 'ตรวจงบรายวันและรายเดือน'),
    price: t('A current quote is required.', 'ต้องมีราคาปัจจุบัน'),
    quota: t('Check quota, spending data and capacity.', 'ตรวจโควตา ยอดใช้จ่าย และทรัพยากร'),
    busy: t('Busy or reserved. Refresh before retrying.', 'เครื่องไม่ว่างหรือมีการจอง ให้โหลดข้อมูลใหม่'),
    duplicate: t('Request already recorded. Reconcile with the provider.', 'บันทึกคำขอนี้แล้ว ตรวจสอบกับผู้ให้บริการ'),
    'use-existing': t('Use available hosts first.', 'ใช้เครื่องที่มีอยู่ก่อน'),
    permission: t('Provider denied this request.', 'ผู้ให้บริการปฏิเสธคำขอ'),
    identity: t('Check the provider account and machine.', 'ตรวจบัญชีผู้ให้บริการและเครื่อง')
  }
  function reset() {
    serial++
    admin = null
    accounts = []
    $('adminKey').value = ''
    $('adminLogin').hidden = false
    $('adminPanel').hidden = true
    output.replaceChildren()
    $('cloudAccount').replaceChildren()
    price()
    message('')
  }
  async function run(body, display) {
    if (!admin || writing) return
    const id = ++serial
    const write = !!body.confirm || ['limits', 'demand'].includes(body.action)
    writing = write
    message(t('Contacting controller…', 'กำลังติดต่อ Controller…'))
    try {
      const response = await post(admin.origin, 'manage', admin.key, body)
      if (id !== serial || !admin) return
      message('')
      display(response)
    } catch (error) {
      if (id !== serial) return
      if (error.message === '401') reset()
      message(errors[error.reason] ?? (error.message === '429' ? t('Rate limited. Wait before retrying.', 'คำขอถี่เกินไป กรุณารอ') :
        write ? t('Check provider state before retrying. The outcome is unknown.', 'ยังไม่ทราบผล ตรวจสถานะกับผู้ให้บริการก่อนทำซ้ำ') :
          t('Check controller access and provider permissions.', 'ตรวจสิทธิ์ของ Controller และผู้ให้บริการ')))
    } finally { if (write) writing = false }
  }
  $('controlURL').oninput = () => { $('adminKey').value = ''; reset() }
  $('signOut').onclick = reset
  $('adminLogin').onsubmit = event => {
    event.preventDefault()
    const key = $('adminKey').value.trim()
    $('adminKey').value = ''
    try {
      const origin = serverOrigin($('controlURL').value.trim())
      if (!/^[\w-]{32,128}$/.test(key)) throw new Error()
      admin = { origin, key }
      run({ action: 'accounts' }, result => {
        accounts = result.accounts
        choices($('cloudAccount'), accounts.map(a => [a.id, [a.provider, a.id, a.owner].join(' / ')]))
        $('adminLogin').hidden = true
        $('adminPanel').hidden = false
        if (accounts.length) inventory()
        else message(t('Enroll accounts on the controller first.', 'เพิ่มบัญชีที่ Controller ก่อน'))
      })
    } catch { message(t('Check HTTPS and your management key.', 'ตรวจ HTTPS และคีย์จัดการ')) }
  }
  function formNumber(text, value) {
    const element = node('label', text)
    const input = node('input')
    input.type = 'number'
    input.required = true
    input.step = 'any'
    input.min = '0'
    input.value = value
    element.append(input)
    return { element, input }
  }
  function budget(base, b) {
    const el = node('details')
    el.append(node('summary', b.scope + ' · ' + t('Budget USD', 'งบ USD')))
    el.append(node('p', [t('Spent today / month ', 'ใช้วันนี้ / เดือนนี้ ') + (b.spentDay ?? '—') + ' / ' + (b.spentMonth ?? '—'),
      t('Held ', 'กันไว้ ') + b.reserved, t('Credits ', 'เครดิต ') + (b.credits ?? '—'), b.asOf ?? '—',
      b.fresh ? '' : t('Stale or missing data', 'ข้อมูลล้าสมัยหรือไม่พร้อม')].filter(Boolean).join(' · ')))
    if (b.daily == null || b.monthly == null) return el
    const daily = formNumber(t('Daily', 'รายวัน'), b.daily)
    const monthly = formNumber(t('Monthly', 'รายเดือน'), b.monthly)
    const form = node('form', null, 'fields')
    form.append(daily.element, monthly.element, node('button', t('Save limits', 'บันทึกงบ')))
    form.onsubmit = event => {
      event.preventDefault()
      run({ ...base, action: 'limits', scope: b.scope, daily: daily.input.valueAsNumber,
        monthly: monthly.input.valueAsNumber }, () => {
        message(t('Limits saved. Reload machines.', 'บันทึกงบแล้ว โหลดรายการเครื่องใหม่'))
      })
    }
    el.append(form)
    return el
  }
  function confirmAction(parent, base, m, action, reserveHours) {
    const form = node('form', null, 'confirmAction')
    const { region, id } = m
    const identity = [base.provider, base.owner, base.account, region, id, action].join('/')
    form.append(node('b', identity), node('p', action === 'delete' ?
      t('Permanent deletion may destroy stored data.', 'การลบถาวรอาจทำให้ข้อมูลสูญหาย') :
      t('Charges may apply. Budget reservation (hours) ', 'อาจมีค่าใช้จ่าย จำนวนชั่วโมงที่กันงบไว้ ') + (reserveHours ?? '—')))
    const field = node('label', t('Type the ID to confirm ', 'พิมพ์รหัสเพื่อยืนยัน ') + id)
    const input = node('input')
    input.required = true
    input.autocapitalize = 'off'
    input.autocomplete = 'off'
    field.append(input)
    form.append(field, node('button', labels[action]), button(t('Cancel', 'ยกเลิก'), () => form.remove()))
    form.onsubmit = event => {
      event.preventDefault()
      if (input.value !== id) return input.focus()
      form.remove()
      run({ ...base, action, region, id, confirm: identity }, result => {
        output.replaceChildren()
        message(t('Request accepted. Reload to check state. ', 'รับคำขอแล้ว โหลดรายการเพื่อตรวจสถานะ ') + (result.id ?? result.operation ?? ''))
      })
    }
    parent.querySelector('form')?.remove()
    parent.append(form)
    input.focus()
  }
  function inventory() {
    if (writing) return
    const a = accounts.find(x => x.id === $('cloudAccount').value)
    if (!a) return
    const base = { provider: a.provider, owner: a.owner, account: a.id }
    output.replaceChildren()
    run({ ...base, action: 'list' }, response => {
      const { machines, templates, capabilities, budgets, reserveHours } = response
      const row = node('div', null, 'actions')
      const regions = new Set([...(a.regions ?? []), ...[...machines, ...templates].map(m => m.region).filter(Boolean)])
      const select = node('select')
      select.setAttribute('aria-label', labels.regions)
      choices(select, [['', t('All regions', 'ทุกภูมิภาค')], ...[...regions].map(v => [v, v])])
      const detail = node('pre')
      detail.hidden = true
      row.append(select)
      for (const action of ['regions', 'types', 'quota', 'billing']) {
        if (!capabilities.includes(action)) continue
        row.append(button(labels[action], () => {
          const region = select.value || a.regions?.[0]
          run({ ...base, action, region }, data => {
            detail.hidden = false
            detail.textContent = [labels[action], region, data.asOf, JSON.stringify(data.data, null, 2)].filter(Boolean).join('\n')
          })
        }))
      }
      for (const pool of response.demandPools ?? []) {
        row.append(button(t('Request capacity · may incur charges · ', 'ขอเพิ่มเครื่อง · อาจมีค่าใช้จ่าย · ') + pool, () => {
          run({ ...base, action: 'demand', pool }, result => message(result.available ?
            t('Free slot on ', 'มีช่องว่างบน ') + result.available :
            t('Scaling requested. Reload machines.', 'ส่งคำขอแล้ว โหลดรายการเครื่องใหม่')))
        }))
      }
      output.append(node('p', t('Estimates in USD. Provider billing may be delayed.', 'ราคาประมาณเป็น USD ยอดเรียกเก็บอาจล่าช้า')),
        ...budgets.map(b => budget(base, b)), row, detail)
      const results = node('div')
      output.append(results)
      for (const m of machines) if (m.origin) {
        const headroom = budgets.filter(b => b.fresh && b.daily != null && b.monthly != null &&
          b.spentDay != null && b.spentMonth != null).map(b => Math.min(b.daily - b.spentDay, b.monthly - b.spentMonth) - b.reserved)
        price(m.origin, { ...m.cost, remainingUSD: headroom.length ? Math.min(...headroom) : null })
      }
      function list() {
        results.replaceChildren()
        for (const m of [...machines, ...templates]) {
          if (select.value && m.region !== select.value) continue
          const card = node('article', null, 'machine')
          const cost = m.cost
          card.append(node('b', [m.name, m.id, m.region, m.status].filter(Boolean).join(' · ')),
            node('small', [(m.vcpu ?? '—') + ' vCPU', m.ramMiB ? m.ramMiB + ' MiB' : (m.ramGB ?? '—') + ' GB',
              m.gpu ?? 'GPU —', (m.vramMiB ?? '—') + ' MiB VRAM', m.spot ? 'Spot' : '', m.preemptible ? 'Preemptible' : ''].filter(Boolean).join(' · ')),
            node('p', [t('Est. USD per hour / day / month', 'ประมาณ USD ต่อชั่วโมง / วัน / เดือน'),
              [cost.hourly, cost.daily, cost.monthly].map(n => n?.toFixed(3) ?? '—').join(' / '), cost.asOf].join(' · ')))
          const info = node('details')
          info.append(node('summary', t('Rates & network', 'ราคาและเครือข่าย')),
            node('pre', JSON.stringify({ ...cost.parts, stoppedHourly: cost.stoppedHourly, HTTPS: m.http, TCP: m.tcp }, null, 2)))
          const row = node('div', null, 'actions')
          const address = m.origin ?? m.http?.[0]
          if (address) row.append(button(t('Connect runtime', 'เชื่อมต่อ Runtime'), () => login({
            provider: a.provider, name: m.name, region: m.region, account: a.id, pool: m.pool, origin: serverOrigin(address)
          })))
          for (const action of m.actions) {
            const text = m.installsRuntime && action === 'create' ?
              t('Create with Runtime', 'สร้างพร้อมติดตั้ง Runtime') : labels[action]
            row.append(button(text, () => confirmAction(card, base, m, action, reserveHours)))
          }
          card.append(info, row)
          results.append(card)
        }
      }
      select.onchange = list
      list()
    })
  }
  $('inventory').onclick = $('cloudAccount').onchange = inventory
  return { reset }
}
