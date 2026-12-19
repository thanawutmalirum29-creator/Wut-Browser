let value = null
onconnect = event => {
  const port = event.ports[0]
  port.onmessage = ({data}) => {
    if (data !== null) value = data
    port.postMessage(value)
  }
}
