// A disposable input target. No analytics, storage, network calls or game automation.
document.querySelector('form').onsubmit = event => {
  event.preventDefault()
  const text = document.querySelector('input').value
  document.querySelector('output').textContent = '✓ ' + text
}
