// Pages appends matching policies. Two CSP values are both enforced, while
// Node setHeader() alone would silently replace the first in our fixtures.
export function pagesHeaders(text) {
  const rules = []
  let current
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('/')) {
      current = { path: line, headers: {}, detach: new Set() }
      rules.push(current)
      continue
    }
    if (line.startsWith('! ')) {
      current.detach.add(line.slice(2).trim())
      continue
    }
    const split = line.indexOf(':')
    if (!current || split < 1) throw Error('Invalid Pages header')
    const name = line.slice(0, split), value = line.slice(split + 1).trim()
    if (!current.detach.has(name) && name === 'Content-Security-Policy' &&
        rules.some(rule => rule.path === '/*' && rule.headers[name])) {
      throw Error('Detach the wildcard CSP before replacing it')
    }
    current.headers[name] = value
  }
  // These static fixtures only support detach followed by explicit replacement.
  for (const { headers, detach } of rules) {
    for (const name of detach) if (!headers[name]) throw Error('Missing replacement header')
  }
  return rules.map(({ path, headers }) => ({ path, headers }))
}
