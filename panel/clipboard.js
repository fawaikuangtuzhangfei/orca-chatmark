// Orca's isolated frame permits synchronous, user-initiated copy only.
export function copyPlain(text) {
  const origin = document.activeElement
  const source = document.createElement('textarea')
  source.readOnly = true
  source.className = 'copy-source'
  source.value = text
  document.body.append(source)
  const write = event => {
    if (!event.clipboardData) return
    event.clipboardData.setData('text/plain', text)
    event.preventDefault()
  }
  try {
    source.focus({ preventScroll: true })
    source.select()
    document.addEventListener('copy', write, true)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    document.removeEventListener('copy', write, true)
    source.remove()
    origin?.focus({ preventScroll: true })
  }
}
