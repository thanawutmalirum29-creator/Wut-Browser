// One scheduler per receiver group. The only keys accepted by the arbiter are
// opaque per-view IDs. It has no handles to a tab, keyboard or control channel.
;(() => {
  'use strict'
  const rates = [4,8,16,32,64,128,256,512,1000,2000,5000,10000]
  const intervals = [1,2,3,5,10,15,30,60,120,300,600]
  const heights = [64,96,120,144,180,240,360,480,540,720,1080]
  const number = (v, fallback, min, max) => Number.isFinite(v) && v >= min && v <= max ? v : fallback
  const one = (v, list) => list.includes(v) ? v : list[0]
  const preset = {
    extreme: { limit: 16, share:'main', delivery:'input', height:96, jpeg:30 },
    ultra: { limit:64, share:'sequence', delivery:'interval', seconds:5, height:144, jpeg:36 },
    saver: { limit:128, share:'equal', delivery:'adaptive', height:240, jpeg:44 },
    text: { limit:256, share:'priority', delivery:'input', height:480, jpeg:76 },
    focus: { focus:'hybrid', share:'priority', delivery:'adaptive', secondary:3 },
    sequence: { share:'sequence', delivery:'interval', seconds:2, focus:'oldest' },
    balanced: { share:'equal', delivery:'adaptive', height:360, jpeg:67 },
    high: { share:'priority', delivery:'interval', seconds:1, height:720, jpeg:82 },
    performance: { share:'priority', delivery:'interval', seconds:.1, height:480, jpeg:60 },
    manual: { delivery:'manual' },
    freeze: { delivery:'freeze' }
  }
  const focusModes = ['touch','manual','lock','rotate','change','oldest','hybrid']
  const policies = ['equal','priority','weighted','main','sequence']
  function config(value = {}) {
    const image = number(value.image,75,1,100)
    const control = number(value.control,Math.min(15,100-image),0,100-image)
    return { auto:value.auto===true, limit:number(value.limit,0,0,1000000), image, control, system:100-image-control,
      share: one(value.share,policies), focus: one(value.focus,focusModes),
      seconds:number(value.seconds,10,1,86400), secondary:number(value.secondary,2,.1,86400),
      capHour:number(value.capHour,0,0,1e9), capDay:number(value.capDay,0,0,1e9),
      capSession:number(value.capSession,0,0,1e9), action:one(value.action,['warn','lower','slower','pause']) }
  }
  function pane(v = {}) {
    return { delivery:one(v.delivery,['adaptive','interval','input','manual','change','freeze','hybrid']),
      region:v.region !== false, seconds:number(v.seconds,1,.1,86400), weight:number(v.weight,1,1,100),
      limit:number(v.limit,0,0,1000000), rotate:v.rotate !== false, interaction:v.interaction !== false,
      height:Number.isInteger(v.height) ? number(v.height,0,64,1080) : 0,
      jpeg:number(v.jpeg,0,30,90), background:number(v.background,0,0,86400),
      view:one(v.view,['fit','portrait','landscape','custom']), width:number(v.width,1280,64,2048),
      rows:number(v.rows,720,64,2048) }
  }
  class Budget {
    constructor(settings, restore = {}) {
      this.config = config(settings)
      this.views = new Map(restore.views || [])
      this.ledger = restore.ledger || { bytes:0, images:0, since:0 }
      this.focus = restore.focus
      this.focusAt = restore.focusAt || 0
      this.next = restore.next || 0
      this.payloadNext = restore.payloadNext || 0
      this.pendingFocus = restore.pendingFocus
      this.serial = restore.serial || 0
      this.estimate = restore.estimate || 512
    }
    export() {
      const { ledger, focus, focusAt, next, serial } = this
      return { views:[...this.views], ledger, focus, focusAt, next, serial, estimate:this.estimate,
        payloadNext:this.payloadNext,pendingFocus:this.pendingFocus }
    }
    configure(settings) {
      const updated = config(settings)
      // Changing the selected target must not erase outstanding byte debt.
      if (!updated.limit && !updated.auto) this.next = this.payloadNext = 0
      if (updated.focus!==this.config.focus) this.pendingFocus = undefined
      this.config = updated
    }
    get rate() { return this.config.auto ? this.estimate : this.config.limit }
    usage(now) {
      const l = this.ledger
      if (!l.since) l.since = now
      const hour = Math.floor(now / 3600000)
      const day = Math.floor(hour / 24)
      if (hour !== l.hour) Object.assign(l,{hour,hourBytes:0})
      if (day !== l.day) Object.assign(l,{day,dayBytes:0})
      let level = 0
      const c = this.config
      for (const [bytes, max] of [[l.bytes+(l.extraBytes||0),c.capSession],[l.hourBytes,c.capHour],[l.dayBytes,c.capDay]]) {
        if (max) level = Math.max(level, bytes / (max * 1000000))
      }
      return { ...l, level, action:level >= .9 ? c.action : '' }
    }
    update(id, now, value = {}) {
      const row = this.views.get(id) || { joined:now, at:now, due:0, active:true, seen:0, received:0,
        bytes:0, changed:0, last:0, served:0, interacted:0, rotate:true, weight:1, limit:0 }
      Object.assign(row, value, {at:now})
      if (!row.active) delete row.waiting
      this.views.set(id,row)
      for (const [key, other] of this.views) {
        if (now - other.at > 90000 && !other.flight) this.views.delete(key)
        if (other.flight && now - other.started > 45000) delete other.flight
      }
      this.choose(now)
      return row
    }
    select(id, now) {
      if (!this.views.get(id)?.active || this.focus === id) return
      this.pendingFocus = undefined
      this.focus = id
      this.focusAt = now
    }
    interact(id, now) {
      const v = this.views.get(id)
      if (!v?.active) return
      v.interacted = now
      if (['touch','hybrid'].includes(this.config.focus)) {
        // Promote immediately, then coalesce oscillating input across panes.
        // A later touch on the primary cancels any pending secondary switch.
        this.pendingFocus = undefined
        if (this.focus===id) return
        const current = this.views.get(this.focus)
        if (current?.interacted && now-this.focusAt<150) {
          this.pendingFocus = id
          return this.focusAt+150-now
        }
        this.select(id,now)
      }
    }
    choose(now) {
      const active = [...this.views].filter(([,r]) => r.active)
      const current = this.views.get(this.focus)
      if (!active.length) return
      const {focus,seconds} = this.config
      if (!current?.active) {
        if (current && focus === 'lock') return
        this.select(active[0][0], now)
        return
      }
      if (this.pendingFocus && ['touch','hybrid'].includes(focus) && now-this.focusAt>=150) {
        const pending = this.pendingFocus
        this.pendingFocus = undefined
        if (this.views.get(pending)?.active) return this.select(pending,now)
      }
      if (['touch','manual','lock'].includes(focus)) return
      const eligible = active.filter(([,r]) => r.rotate)
      if (eligible.length < 1 || now-this.focusAt < 1000) return
      if (focus === 'hybrid' && now-current.interacted < 3000) return
      if (['hybrid','change'].includes(focus)) {
        const latest = eligible.filter(([,r]) => r.changed > this.focusAt && r.changed > current.changed + 300)
          .sort((a,b) => b[1].changed-a[1].changed)[0]
        if (latest) return this.select(latest[0],now)
        if (focus === 'change') return
      }
      if (now-this.focusAt < seconds*1000) return
      if (focus === 'rotate') {
        const cursor = eligible.findIndex(([key]) => key===this.focus)
        this.select(eligible[(cursor+1)%eligible.length][0],now)
      } else {
        const oldest = eligible.filter(([key]) => key !== this.focus).sort((a,b) => a[1].last-b[1].last || a[1].served-b[1].served)[0]
        if (oldest) this.select(oldest[0],now)
      }
    }
    // A permit covers a single fetch. Settling an obsolete response still
    // charges it, even when a newer input makes the decoder discard its image.
    admit(id, now, value = {}) {
      const {explicit,...details} = value
      const row = this.update(id, now, details)
      const {share} = this.config, limit = this.rate
      const primary = this.focus === id
      const answer = {primary, wait:0, usage:this.usage(now)}
      const denied = (wait,reason) => ({...answer,wait:Math.max(1,Math.ceil(wait)),reason})
      if (row.flight) return denied(50,'busy')
      if (!row.active && !row.background) return denied(20000,'hidden')
      if (answer.usage.action === 'pause' && answer.usage.level >= 1) return denied(20000,'cap')
      if (share === 'main' && !primary && !row.probe && !explicit) return denied(500,'secondary')
      if (row.limit && now < row.due) return denied(row.due-now,'tab')
      if (limit || share === 'sequence') {
        row.waiting ??= now
        row.ready = now
        // Give a fresh group one initial image before charging setup traffic.
        const due = Math.max(this.next,this.serial ? this.payloadNext : 0)
        if (now < due) return denied(due-now,'group')
        const peers = [...this.views]
        if (peers.some(([,r]) => r.flight)) return denied(65,'busy')
        const score = ([key,v]) => {
          const weight = share === 'weighted' ? v.weight : share === 'priority' && key === this.focus ? 4 : 1
          return (now-v.waiting) * weight
        }
        const next = peers.filter(([,v]) => v.waiting != null && now-v.ready < 1250 && (v.active || v.background))
          .sort((a,b) => score(b)-score(a) || a[1].served-b[1].served)[0]
        if (next && next[0] !== id) return denied(70,'order')
      }
      delete row.waiting
      row.flight = ++this.serial
      row.started = now
      // Scheduling leases may expire or disappear with a closed pane. The
      // pending request alone retains this one-use accounting receipt, so its
      // eventual bytes are still charged without retaining abandoned records.
      // Only the numeric lease enters export()/cross-WebView storage.
      const serial = row.flight, started = now
      let consumed = false
      const ticket = owner => {
        if (consumed || owner !== id) return
        consumed = true
        return { serial, started }
      }
      return {...answer, ticket}
    }
    // Keep controls and heartbeats independent. Only a later image request
    // pays back measured JSON/RTP payload that exceeded reserved capacity.
    // A second deadline avoids double charging frames against their share.
    account(id, now, bytes, started = now, frame = false) {
      if (!Number.isSafeInteger(bytes) || bytes<=0) return
      this.usage(now)
      const row = this.views.get(id), l = this.ledger
      l.hourBytes += bytes
      l.dayBytes += bytes
      if (!frame) {
        l.extraBytes = (l.extraBytes||0)+bytes
        if (row) row.extraBytes = (row.extraBytes||0)+bytes
      }
      if (this.rate) this.payloadNext = Math.max(this.payloadNext,started)+Math.ceil(bytes*8/this.rate)
      if (row?.limit) row.due = Math.max(row.due,started)+Math.ceil(bytes*8/row.limit)
    }
    settle(id, ticket, now, bytes, changed, hash) {
      const receipt = typeof ticket === 'function' && ticket(id)
      if (!receipt) return false
      const { serial, started } = receipt
      const row = this.views.get(id)
      if (row) {
        if (row.flight === serial) delete row.flight
        row.served = now
      }
      if (bytes <= 0 || !Number.isSafeInteger(bytes)) return true
      this.account(id,now,bytes,started,true)
      const l = this.ledger
      l.bytes += bytes
      if (row) {
        row.bytes += bytes
        row.received++
        if (hash) row.seen = now
        if (changed) { row.changed = now; row.last = now }
      }
      if (changed) l.images++
      if (this.config.auto && bytes>=1024 && now>started) {
        // Measured application throughput includes Host work. Use a cautious
        // moving target, not a claim about the underlying connection speed.
        const sample = bytes*8 / (now-started)
        this.estimate = Math.round(Math.max(4,Math.min(10000,.7*this.estimate+.3*sample)))
      }
      const limit = this.rate, {image} = this.config
      // Decimal kbps == bits/ms. JSON payload only. A frame can overshoot
      // the initial allocation. The next request pays that debt in full.
      if (limit) this.next = Math.max(this.next,started) + Math.ceil(bytes * 8 * 100 / (limit*image))
      return true
    }
    drop(id) {
      this.views.delete(id)
      if (id === this.focus) this.focus = undefined
    }
  }
  globalThis.WutStream = { Budget, config, pane, preset, rates, heights, intervals, focusModes, policies }
})()
