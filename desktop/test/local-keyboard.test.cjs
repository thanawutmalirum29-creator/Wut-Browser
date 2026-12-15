'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Run the shipped editor and isolated preload against a small DOM/IPC model.
// This proves policy and field classification, not physical keyboard/IME input.
function fixture() {
  const listeners = new Map(), sent = []
  class Input {
    constructor(type = 'text', inputMode = '') { this.type = type; this.inputMode = inputMode }
    hasAttribute() { return false }
    getAttribute(name) { return name === 'inputmode' ? this.inputMode || null : null }
    closest() { return null }
  }
  class TextArea extends Input {}
  const document = {
    activeElement: null,
    addEventListener(name, listener) {
      const list = listeners.get(name) || []
      listeners.set(name, [...list, listener])
    }
  }
  const window = {addEventListener() {}}
  const context = vm.createContext({window, document, HTMLInputElement: Input, HTMLTextAreaElement: TextArea,
    require(name) {
      assert.equal(name, 'electron')
      return {ipcRenderer: {on() {}, send(...args) { sent.push(args) }}}
    }})
  for (const name of ['../../app/src/main/assets/cloud/editor.js', '../local-preload.cjs']) {
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, name), 'utf8'), context, {filename: name})
  }
  function fire(name, element, patch = {}) {
    const event = {isTrusted: true, button: 0, composedPath: () => [element], ...patch}
    for (const listener of listeners.get(name) || []) listener(event)
  }
  return {Input, TextArea, document, sent, fire, editor:window.WutEditor}
}

test('Desktop field activation preserves native input mode and sends only its category', () => {
  const {Input, TextArea, document, sent, fire} = fixture()
  for (const [field, kind] of [[new Input(), 'text'], [new TextArea(), 'text'],
    [new Input('text', 'numeric'), 'number'], [new Input('number'), 'number'],
    [new Input('password'), 'password'], [new Input('password', 'numeric'), 'pin']]) {
    const before = field.inputMode
    field.value = 'owned private fixture'
    document.activeElement = field
    for (const event of ['pointerdown', 'focus', 'click']) fire(event, field)
    assert.equal(field.inputMode, before, 'trusted activation must not suppress the native keyboard/IME')
    assert.deepEqual(sent.at(-1), ['wut:field', kind])
  }
})

test('scripted clicks and a different focused field cannot select a keyboard target', () => {
  const {Input, document, sent, fire} = fixture()
  const first = new Input(), second = new Input()
  document.activeElement = first
  fire('click', first, {isTrusted: false})
  fire('click', first, {button: 2})
  assert.deepEqual(sent, [])
  fire('click', second)
  assert.deepEqual(sent, [['wut:field', '']])
})

test('native password focus stays private if the same field is later displayed as text', () => {
  const {Input, document, sent, fire, editor} = fixture()
  const field = new Input('password')
  field.value = 'owned private fixture'
  document.activeElement = field
  fire('focus',field)
  assert.equal(field.inputMode,'','privacy observation must not suppress native input')
  field.type = 'text'
  fire('click',field)
  assert.deepEqual(sent,[['wut:field','password']])
  assert.equal(editor.preview(field).masked,true,'shown-password content remains unavailable to the Wut preview')
})
