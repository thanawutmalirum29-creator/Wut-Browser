import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../../app/src/main/assets/cloud/keyboard.js', import.meta.url), 'utf8')
const code = source.slice(source.indexOf('  function systemInput('), source.indexOf('  function clearInput(')) +
  source.slice(source.indexOf('  function flush('), source.indexOf('  function hide('))

// Exercise the actual shipped event handlers. This models event ordering and
// target ownership; the separate browser and Electron tests prove native input.
function input() {
  const commands = [], clipboard = [], notifications = []
  const target = {}, context = vm.createContext({
    document: {createElement: () => Object.assign(new EventTarget(), {dataset: {}, value: '', setAttribute() {}})},
    secret: () => false, valid: value => value === target,
    native: true, hardwareMode: true, composing: false, proxy: null, target,
    run: command => commands.push(JSON.parse(JSON.stringify(command))),
    clip: action => clipboard.push(action), notify: () => notifications.push('unsupported'),
    hide() {}, returnToDeck() {}, setTimeout
  })
  vm.runInContext(code + '\nproxy = systemInput(target)', context)
  function key(key, modifiers = {}) {
    const event = {key, ...modifiers, prevented: false, preventDefault() { this.prevented = true }}
    context.proxy.onkeydown(event)
    return event
  }
  return {key, context, commands, clipboard, notifications}
}

test('unsupported Cloud edit chords cannot mutate the hidden proxy or report a remote command', () => {
  for (const [key, modifiers] of [['z', {ctrlKey:true}], ['Z', {metaKey:true,shiftKey:true}],
    ['y', {ctrlKey:true}], ['Home', {}], ['End', {shiftKey:true}], ['Delete', {}],
    ['Backspace', {ctrlKey:true}], ['ArrowLeft', {ctrlKey:true}], ['Backspace', {altKey:true}]]) {
    const r = input()
    const event = r.key(key, modifiers)
    assert.equal(event.prevented, true, key + ' must not edit the local proxy')
    assert.deepEqual(r.commands, [])
    assert.deepEqual(r.clipboard, [])
    assert.deepEqual(r.notifications, ['unsupported'])
  }
})

test('supported navigation and semantic clipboard shortcuts stay distinct from normal text and AltGr', () => {
  const r = input()
  for (const key of ['Enter','Backspace','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Tab','Escape']) {
    assert.equal(r.key(key, {shiftKey:true}).prevented, true)
    assert.deepEqual(r.commands.at(-1), {op:'key', key, shift:true})
  }
  for (const key of ['a','c','x','v']) assert.equal(r.key(key, {ctrlKey:true}).prevented, true)
  assert.deepEqual(r.commands.at(-1), {op:'all'})
  assert.deepEqual(r.clipboard, ['Copy','Cut','Paste'])
  assert.equal(r.key('ก').prevented, false)
  assert.equal(r.key('@', {ctrlKey:true,altKey:true}).prevented, false, 'AltGr remains a native text path')
})

test('composition commits once and late composition from a replaced proxy cannot reach its new target', async () => {
  const r = input(), old = r.context.proxy
  old.dispatchEvent(new Event('compositionstart'))
  old.value = 'ก'
  old.oninput({isComposing:true})
  old.value = 'กุ้ง'
  old.dispatchEvent(new Event('compositionend'))
  old.oninput({isComposing:false})
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(r.commands, [{op:'insert',text:'กุ้ง'}])
  r.context.proxy = {value:''}
  old.value = 'late owned fixture'
  old.dispatchEvent(new Event('compositionend'))
  old.oninput({isComposing:false})
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(r.commands, [{op:'insert',text:'กุ้ง'}])
})

test('compositionend commits once when the IME omits a final non-composing input', async () => {
  const r = input(), proxy = r.context.proxy
  proxy.dispatchEvent(new Event('compositionstart'))
  proxy.value = 'ไท'
  proxy.oninput({isComposing:true})
  assert.deepEqual(r.commands, [])
  proxy.value = 'ไทย'
  proxy.dispatchEvent(new Event('compositionend'))
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(r.commands, [{op:'insert',text:'ไทย'}])
  assert.equal(proxy.value, '')
})
